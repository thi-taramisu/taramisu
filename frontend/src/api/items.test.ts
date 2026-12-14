import { http, HttpResponse } from 'msw'
import { setupServer } from 'msw/node'
import { afterAll, afterEach, beforeAll, describe, expect, it } from 'vitest'
import { createApiClient } from './client'
import { ApiError } from './errors'
import { createItemApi } from './items'
import { createMockItemApi } from './mocks/mockItemApi'
import type { ItemDefinition } from './models/item'

const baseUrl = 'http://api.test'
const projectId = '6f1c2a34-5b6d-4e7f-8a9b-0c1d2e3f4a5b'
const items = `${baseUrl}/api/v1/projects/${projectId}/item-definitions`
const server = setupServer()

// As the backend sends it: empty optional fields are left out.
const ecu: ItemDefinition = {
  id: '0b7e1d2c-3a4f-4b5c-8d6e-7f8a9b0c1d2e',
  tara_project_id: projectId,
  display_id: 'IT-1',
  version: 1,
  name: 'Battery ECU',
  scope_type: 'ITEM',
  lifecycle_phase: 'Concept',
  created_at: '2026-11-20T08:00:00Z',
}

beforeAll(() => server.listen({ onUnhandledFrame: 'error' }))
afterEach(() => server.resetHandlers())
afterAll(() => server.close())

function createApi() {
  return createItemApi(createApiClient({ baseUrl }), createMockItemApi())
}

async function rejection(promise: Promise<unknown>) {
  const error = await promise.then(
    () => { throw new Error('expected a rejection') },
    (reason: unknown) => reason,
  )
  expect(error).toBeInstanceOf(ApiError)
  return error as ApiError
}

/** The tree node of a backend element. */
const node = (type: 'damage-scenarios' | 'threat-scenarios' | 'attack-paths', { id, display_id, title }: { id: string; display_id: string; title: string }) =>
  ({ type, id, code: display_id, name: title })

describe('createItemApi', () => {
  it('lists and gets the item definitions of a project', async () => {
    server.use(
      http.get(items, () => HttpResponse.json([ecu])),
      http.get(`${items}/:itemId`, () => HttpResponse.json(ecu)),
    )
    const api = createApi()

    expect(await api.items.list(projectId)).toEqual([ecu])
    expect(await api.items.get(projectId, ecu.id)).toEqual(ecu)
  })

  it('reads every page of a project with more items than one page holds', async () => {
    const all = Array.from({ length: 150 }, (_, index) => ({ ...ecu, id: `item-${index}`, name: `Item ${index}` }))
    const pages: string[] = []
    server.use(
      http.get(items, ({ request }) => {
        const query = new URL(request.url).searchParams
        const limit = Number(query.get('limit'))
        const offset = Number(query.get('offset'))
        pages.push(`${offset}+${limit}`)
        return HttpResponse.json(all.slice(offset, offset + limit))
      }),
    )

    expect(await createApi().items.list(projectId)).toEqual(all)
    expect(pages).toEqual(['0+100', '100+100'])
  })

  it('asks for one more page when the last page is exactly full', async () => {
    const all = Array.from({ length: 100 }, (_, index) => ({ ...ecu, id: `item-${index}` }))
    server.use(
      http.get(items, ({ request }) => {
        const offset = Number(new URL(request.url).searchParams.get('offset'))
        return HttpResponse.json(all.slice(offset, offset + 100))
      }),
    )

    expect(await createApi().items.list(projectId)).toHaveLength(100)
  })

  it('treats a null list as empty', async () => {
    server.use(http.get(items, () => HttpResponse.json(null)))
    expect(await createApi().items.list(projectId)).toEqual([])
  })

  it('reads only the requested page when one is given', async () => {
    const records = Array.from({ length: 102 }, (_, index) => ({ ...ecu, id: String(index) }))
    const requests: Array<[number, number]> = []
    server.use(http.get(items, ({ request }) => {
      const query = new URL(request.url).searchParams
      const limit = Number(query.get('limit'))
      const offset = Number(query.get('offset'))
      requests.push([limit, offset])
      return HttpResponse.json(records.slice(offset, offset + limit))
    }))
    const api = createApi().items

    expect(await api.list(projectId, { limit: 2, offset: 99 })).toEqual(records.slice(99, 101))
    expect(requests).toEqual([[2, 99]])
  })

  it('creates an item with the trimmed name', async () => {
    let body: unknown
    server.use(
      http.post(items, async ({ request }) => {
        body = await request.json()
        return HttpResponse.json(ecu, { status: 201 })
      }),
    )

    const created = await createApi().items.create(projectId, { name: '  Battery ECU ', scope_type: 'ITEM', lifecycle_phase: 'Concept' })

    expect(body).toEqual({ name: 'Battery ECU', scope_type: 'ITEM', lifecycle_phase: 'Concept' })
    expect(created).toEqual(ecu)
  })

  it('patches only the given fields and sends null to clear one', async () => {
    let body: unknown
    server.use(
      http.patch(`${items}/:itemId`, async ({ request, params }) => {
        body = await request.json()
        return HttpResponse.json({ ...ecu, id: params.itemId, name: 'Battery ECU v2' })
      }),
    )
    const api = createApi()

    const updated = await api.items.update(projectId, ecu.id, { name: ' Battery ECU v2 ', boundary: null })
    expect(body).toEqual({ name: 'Battery ECU v2', boundary: null })
    expect(updated.name).toBe('Battery ECU v2')

    await api.items.update(projectId, ecu.id, { functions: 'Charging' })
    expect(body).toEqual({ functions: 'Charging' })
  })

  it('deletes an item', async () => {
    let deleted: unknown
    let version: string | null = null
    server.use(
      http.delete(`${items}/:itemId`, ({ params, request }) => {
        deleted = params.itemId
        version = request.headers.get('If-Match')
        return new HttpResponse(null, { status: 204 })
      }),
    )

    await createApi().items.delete(projectId, ecu.id, 8)

    expect(deleted).toBe(ecu.id)
    expect(version).toBe('"8"')
  })

  it('rejects with the status and the problem detail', async () => {
    server.use(
      http.get(`${items}/:itemId`, () =>
        HttpResponse.json({ status: 404, title: 'Not Found', detail: 'item definition not found' }, { status: 404 })),
      http.delete(`${items}/:itemId`, () =>
        HttpResponse.json({ status: 409, title: 'Conflict', detail: 'item definition has dependent records' }, { status: 409 })),
    )
    const api = createApi()

    const notFound = await rejection(api.items.get(projectId, ecu.id))
    expect(notFound.status).toBe(404)
    expect(notFound.message).toBe('item definition not found')
    expect((await rejection(api.items.delete(projectId, ecu.id))).status).toBe(409)
  })

  it('loads damage scenarios and attack paths while risks stay unavailable', async () => {
    server.use(
      http.get(`${items}/:itemId`, () => HttpResponse.json(ecu)),
      http.get(`${baseUrl}/api/v1/item-definitions/${ecu.id}/damage-scenarios`, () => HttpResponse.json([])),
      http.get(`${baseUrl}/api/v1/item-definitions/${ecu.id}/damage-scenario-asset-properties`, () => HttpResponse.json([])),
      http.get(`${baseUrl}/api/v1/item-definitions/${ecu.id}/assets`, () => HttpResponse.json([])),
      http.get(`${baseUrl}/api/v1/item-definitions/${ecu.id}/attack-paths`, () => HttpResponse.json([])),
    )
    const api = createApi()

    expect(await api.content.risks(projectId, ecu.id)).toEqual([])
    expect(await api.content.damageScenarios(projectId, ecu.id)).toEqual([])
    expect(await api.content.attackPaths(projectId, ecu.id)).toEqual([])
  })

  it('lists threat scenarios with a damage scenario and attack paths with a threat scenario below the item, the others as unassigned', async () => {
    const inEcu = `${baseUrl}/api/v1/item-definitions/${ecu.id}`
    const element = (id: string, code: string, title: string) => ({ id, item_definition_id: ecu.id, display_id: code, version: 1, title })
    const spoofing = element('b1000000-0000-4000-8000-000000000001', 'TS-1', 'Spoofed CAN message')
    const replay = element('b1000000-0000-4000-8000-000000000002', 'TS-2', 'Replayed command')
    const injection = { ...element('c1000000-0000-4000-8000-000000000001', 'AP-1', 'Inject via OBD'), is_partial_early_stage: false, initial_rating_method: 'ATTACK_POTENTIAL' }
    const sniffing = { ...element('c1000000-0000-4000-8000-000000000002', 'AP-2', 'Sniff the bus'), is_partial_early_stage: false, initial_rating_method: 'ATTACK_POTENTIAL' }
    const fire = { id: 'd1000000-0000-4000-8000-000000000001', item_definition_id: ecu.id, display_id: 'DS-1', version: 1, title: 'Battery fire' }
    server.use(
      http.get(`${items}/:itemId`, () => HttpResponse.json(ecu)),
      http.get(`${inEcu}/assets`, () => HttpResponse.json([])),
      http.get(`${inEcu}/damage-scenarios`, () => HttpResponse.json([fire])),
      http.get(`${inEcu}/damage-scenario-asset-properties`, () => HttpResponse.json([])),
      http.get(`${inEcu}/threat-scenarios`, () => HttpResponse.json([spoofing, replay])),
      http.get(`${inEcu}/attack-paths`, () => HttpResponse.json([injection, sniffing])),
      http.get(`${inEcu}/threat-damage-links`, () => HttpResponse.json([{ id: 'l-1', threat_scenario_id: spoofing.id, damage_scenario_id: fire.id }])),
      http.get(`${inEcu}/threat-attack-path-links`, () => HttpResponse.json([{ id: 'l-2', threat_scenario_id: replay.id, attack_path_id: injection.id }])),
    )
    const api = createApi()

    expect(await api.content.children(projectId, ecu.id)).toEqual([
      { ...node('threat-scenarios', spoofing), linkedTo: [fire.id] },
      { ...node('attack-paths', injection), linkedTo: [replay.id] },
    ])
    expect(await api.content.unassigned(projectId, ecu.id)).toEqual([node('damage-scenarios', fire), node('threat-scenarios', replay), node('attack-paths', sniffing)])
    expect(await api.content.threatScenarios(projectId, ecu.id)).toEqual([
      { id: spoofing.id, code: 'TS-1', name: 'Spoofed CAN message' },
      { id: replay.id, code: 'TS-2', name: 'Replayed command' },
    ])
  })

  it('shows the assets of real items from the backend, in the tree without their properties and in the table with their scenario counts', async () => {
    const assets = `${baseUrl}/api/v1/item-definitions/${ecu.id}/assets`
    const firmware = { id: 'a1000000-0000-4000-8000-000000000001', item_definition_id: ecu.id, display_id: 'AS-1', version: 1, name: 'Firmware' }
    server.use(
      http.get(`${items}/:itemId`, () => HttpResponse.json(ecu)),
      http.get(`${baseUrl}/api/v1/item-definitions/${ecu.id}/damage-scenarios`, () => HttpResponse.json([])),
      http.get(`${baseUrl}/api/v1/item-definitions/${ecu.id}/damage-scenario-asset-properties`, () => HttpResponse.json([])),
      http.get(`${baseUrl}/api/v1/item-definitions/${ecu.id}/attack-paths`, () => HttpResponse.json([])),
      http.get(`${baseUrl}/api/v1/item-definitions/${ecu.id}/threat-scenarios`, () => HttpResponse.json([])),
      http.get(`${baseUrl}/api/v1/item-definitions/${ecu.id}/threat-damage-links`, () => HttpResponse.json([])),
      http.get(`${baseUrl}/api/v1/item-definitions/${ecu.id}/threat-attack-path-links`, () => HttpResponse.json([])),
      http.get(assets, () => HttpResponse.json([firmware])),
      http.get(`${assets}/${firmware.id}/cybersecurity-properties`, () =>
        HttpResponse.json([{ id: 'p-1', asset_id: firmware.id, property_type: 'INTEGRITY' }]),
      ),
      http.get(`${assets}/${firmware.id}`, () => HttpResponse.json(firmware)),
      http.post(assets, () => HttpResponse.json(firmware, { status: 201 })),
      http.post(`${assets}/${firmware.id}/cybersecurity-properties`, () => HttpResponse.json({}, { status: 201 })),
    )
    const api = createApi()

    expect(await api.content.children(projectId, ecu.id)).toEqual([{ type: 'assets', id: firmware.id, code: 'AS-1', name: 'Firmware' }])
    const row = { id: firmware.id, code: 'AS-1', name: 'Firmware', component: '', properties: ['I'], damageScenarios: 0, threatScenarios: 0, maxRisk: null }
    expect(await api.content.assets(projectId, ecu.id)).toEqual([row])
    expect(await api.content.addAsset(projectId, ecu.id, { name: 'Firmware', properties: ['I'] })).toEqual(row)
    expect((await api.assets.get(projectId, firmware.id)).name).toBe('Firmware')
  })

  it('serves the example project from the mock item API, without asking the backend', async () => {
    const api = createApi()

    const [headlamp] = await api.items.list('headlamp')
    expect(headlamp.id).toBe('i-01')
    expect((await api.content.children('headlamp', 'i-01')).length).toBeGreaterThan(0)

    const created = await api.items.create('headlamp', { name: 'Rear lamp', scope_type: 'COMPONENT' })
    expect((await api.items.update('headlamp', created.id, { functions: 'Brake light' })).functions).toBe('Brake light')
    await api.items.delete('headlamp', created.id)
    expect((await rejection(api.items.get('headlamp', created.id))).status).toBe(404)
  })
})
