import { http, HttpResponse } from 'msw'
import { setupServer } from 'msw/node'
import { afterAll, afterEach, beforeAll, describe, expect, it, vi } from 'vitest'
import type { AssetApi } from './assets'
import { createApiClient } from './client'
import { ApiError } from './errors'
import type { ItemDefinition } from './models/item'
import { createThreatScenarioApi } from './threatScenarios'

const baseUrl = 'http://api.test'
const projectId = '6f1c2a34-5b6d-4e7f-8a9b-0c1d2e3f4a5b'
const server = setupServer()

const item = (id: string): ItemDefinition => ({
  id,
  tara_project_id: projectId,
  display_id: 'IT-1',
  version: 1,
  name: `Item ${id}`,
  scope_type: 'ITEM',
  created_at: '2026-11-20T08:00:00Z',
})
const ecu = item('0b7e1d2c-3a4f-4b5c-8d6e-7f8a9b0c1d2e')
const gateway = item('1c8f2e3d-4b5a-4c6d-9e7f-8a9b0c1d2e3f')
const spoofing = {
  id: 'b1000000-0000-4000-8000-000000000001',
  item_definition_id: ecu.id,
  display_id: 'TS-1',
  version: 3,
  title: 'Spoofed CAN message',
  elicitation_method: 'STRIDE' as const,
}
/** An asset of the ECU with two declared properties, which targets can link to. */
const firmware = {
  id: 'a1000000-0000-4000-8000-000000000001',
  version: 1,
  item_definition_id: ecu.id,
  code: 'AS-1',
  name: 'Firmware',
  description: null,
  identification_source: null,
  properties: [
    { property: 'C' as const, description: null, id: 'p-c', version: 1 },
    { property: 'I' as const, description: null, id: 'p-i', version: 1 },
  ],
}
const threatsOf = (itemId: string) => `${baseUrl}/api/v1/item-definitions/${itemId}/threat-scenarios`
const linksOf = (itemId: string) => `${baseUrl}/api/v1/item-definitions/${itemId}/threat-scenario-asset-properties`
const ifMatch = (request: Request) => request.headers.get('If-Match') ?? 'no If-Match'

beforeAll(() => server.listen({ onUnhandledRequest: 'error' }))
afterEach(() => server.resetHandlers())
afterAll(() => server.close())

function createApi(items: ItemDefinition[] = [ecu]) {
  const listItems = vi.fn<(projectId: string) => Promise<ItemDefinition[]>>(async () => items)
  const assets = { list: vi.fn<AssetApi['list']>(async () => [firmware]) }
  return { api: createThreatScenarioApi(createApiClient({ baseUrl }), listItems, assets), listItems, assets }
}

async function rejection(promise: Promise<unknown>) {
  const error = await promise.then(
    () => { throw new Error('expected a rejection') },
    (reason: unknown) => reason,
  )
  expect(error).toBeInstanceOf(ApiError)
  return error as ApiError
}

describe('createThreatScenarioApi', () => {
  it('lists the threat scenarios of an item with their display ID', async () => {
    server.use(http.get(threatsOf(ecu.id), () => HttpResponse.json([spoofing])))
    const { api } = createApi()

    expect(await api.list(projectId, ecu.id)).toEqual([{ id: spoofing.id, code: 'TS-1', name: 'Spoofed CAN message' }])
  })

  it('finds the item of a threat scenario that was not listed before and maps its fields', async () => {
    const onGateway = { ...spoofing, item_definition_id: gateway.id }
    server.use(
      http.get(threatsOf(ecu.id), () => HttpResponse.json([])),
      http.get(threatsOf(gateway.id), () => HttpResponse.json([onGateway])),
      http.get(`${threatsOf(gateway.id)}/${spoofing.id}`, () => HttpResponse.json(onGateway)),
    )
    const { api, listItems } = createApi([ecu, gateway])

    expect(await api.service.get(projectId, spoofing.id)).toEqual({
      id: spoofing.id,
      version: 3,
      item_definition_id: gateway.id,
      code: 'TS-1',
      title: 'Spoofed CAN message',
      cause_of_compromise: null,
      elicitation_method: 'STRIDE',
      technical_notes: null,
    })
    await api.service.get(projectId, spoofing.id)
    expect(listItems).toHaveBeenCalledOnce()
  })

  it('rejects a threat scenario that is in none of the items of the project with 404', async () => {
    server.use(http.get(threatsOf(ecu.id), () => HttpResponse.json([])))
    const { api } = createApi()

    expect((await rejection(api.service.get(projectId, spoofing.id))).status).toBe(404)
  })

  it('creates the threat scenario with the trimmed title in its item', async () => {
    let sent: unknown
    server.use(
      http.post(threatsOf(ecu.id), async ({ request }) => {
        sent = await request.json()
        return HttpResponse.json({ ...spoofing, elicitation_method: undefined }, { status: 201 })
      }),
      http.get(`${threatsOf(ecu.id)}/${spoofing.id}`, () => HttpResponse.json(spoofing)),
    )
    const { api, listItems } = createApi()

    const created = await api.service.create(projectId, { item_definition_id: ecu.id, title: ' Spoofed CAN message ', damage_scenario_ids: [] })
    expect(sent).toEqual({ title: 'Spoofed CAN message' })
    expect(created).toMatchObject({ code: 'TS-1', elicitation_method: null })
    // The new threat scenario's page finds its item without walking the items.
    await api.service.get(projectId, created.id)
    expect(listItems).not.toHaveBeenCalled()
  })

  it('does not create a threat scenario linked to damage scenarios, which are not connected yet', async () => {
    const { api } = createApi()

    const create = api.service.create(projectId, { item_definition_id: ecu.id, title: 'Spoofed', damage_scenario_ids: ['ds-1'] })
    expect((await rejection(create)).status).toBe(501)
  })

  it('changes the fields with the trimmed title and the version that was shown', async () => {
    let sent: string | undefined
    server.use(
      http.get(threatsOf(ecu.id), () => HttpResponse.json([spoofing])),
      http.patch(`${threatsOf(ecu.id)}/${spoofing.id}`, async ({ request }) => {
        sent = `${ifMatch(request)} ${JSON.stringify(await request.json())}`
        return HttpResponse.json({ ...spoofing, version: 4, title: 'Forged CAN message', technical_notes: 'Behind the gateway' })
      }),
    )
    const { api } = createApi()

    const updated = await api.service.update(projectId, spoofing.id, { title: ' Forged CAN message ', technical_notes: 'Behind the gateway' }, 3)
    expect(sent).toBe('"3" {"title":"Forged CAN message","technical_notes":"Behind the gateway"}')
    expect(updated).toMatchObject({ version: 4, title: 'Forged CAN message', technical_notes: 'Behind the gateway' })
  })

  it('rejects a change of an outdated version with 412', async () => {
    server.use(
      http.get(threatsOf(ecu.id), () => HttpResponse.json([spoofing])),
      http.patch(`${threatsOf(ecu.id)}/${spoofing.id}`, () =>
        HttpResponse.json({ status: 412, title: 'Precondition Failed' }, { status: 412 })),
    )
    const { api } = createApi()

    expect((await rejection(api.service.update(projectId, spoofing.id, { title: 'Forged' }, 2))).status).toBe(412)
  })

  it('deletes the version that was shown and forgets the item of the threat scenario', async () => {
    let deleted: string | null = null
    server.use(
      http.get(threatsOf(ecu.id), () => HttpResponse.json(deleted ? [] : [spoofing])),
      http.delete(`${threatsOf(ecu.id)}/${spoofing.id}`, ({ request }) => {
        deleted = ifMatch(request)
        return new HttpResponse(null, { status: 204 })
      }),
    )
    const { api } = createApi()

    await api.service.delete(projectId, spoofing.id, 3)
    expect(deleted).toBe('"3"')
    expect((await rejection(api.service.get(projectId, spoofing.id))).status).toBe(404)
  })

  it('reads the risks the backend calculated and names the attack paths they come from', async () => {
    const risksOf = `${baseUrl}/api/v1/threat-scenarios/${spoofing.id}/risks`
    const pathId = 'c1000000-0000-4000-8000-000000000001'
    const value = { id: 'r-1', threat_scenario_id: spoofing.id, impact_rating_id: 'ir-1', risk_score: 4, determination_method: 'RISK_MATRIX', version: 1 }
    server.use(
      http.get(threatsOf(ecu.id), () => HttpResponse.json([spoofing])),
      http.get(risksOf, () => HttpResponse.json({
        attack_paths: [{ id: pathId, feasibility_rating: 'HIGH', is_partial_early_stage: false }],
        feasibility: { rating: 'HIGH', attack_path_id: pathId },
        max_risk_score: 4,
        risk_values: [value],
      })),
      http.get(`${baseUrl}/api/v1/item-definitions/${ecu.id}/attack-paths`, () =>
        HttpResponse.json([{ id: pathId, item_definition_id: ecu.id, display_id: 'AP-1', version: 1, title: 'Inject via OBD' }])),
    )
    const { api } = createApi()

    expect(await api.service.risks(projectId, spoofing.id)).toEqual({
      damageScenarios: [],
      attackPaths: [{ id: pathId, code: 'AP-1', name: 'Inject via OBD', feasibility: 'HIGH', isPartial: false }],
      feasibility: { rating: 'HIGH', attackPathId: pathId },
      riskValues: [value],
    })
  })

  it('reads no attack paths for risks without one and has no feasibility then', async () => {
    server.use(
      http.get(threatsOf(ecu.id), () => HttpResponse.json([spoofing])),
      http.get(`${baseUrl}/api/v1/threat-scenarios/${spoofing.id}/risks`, () => HttpResponse.json({ attack_paths: [], risk_values: [] })),
    )
    const { api } = createApi()

    // The attack path route is not stubbed: asking for it would fail the test.
    expect(await api.service.risks(projectId, spoofing.id)).toEqual({ damageScenarios: [], attackPaths: [], feasibility: null, riskValues: [] })
  })

  it('rejects the risks of a threat scenario of another project with 404, without asking for them', async () => {
    server.use(http.get(threatsOf(ecu.id), () => HttpResponse.json([])))
    const { api } = createApi()

    expect((await rejection(api.service.risks(projectId, spoofing.id))).status).toBe(404)
  })

  it('has no links to damage scenarios and attack paths, which are not connected yet', async () => {
    server.use(
      http.get(threatsOf(ecu.id), () => HttpResponse.json([spoofing])),
      http.get(linksOf(ecu.id), () => HttpResponse.json([])),
    )
    const { api, assets } = createApi()

    expect(await api.service.relations(projectId, spoofing.id)).toEqual({ damageScenarios: [], attackPaths: [], targets: [] })
    // Without a target nothing needs the assets.
    expect(assets.list).not.toHaveBeenCalled()
    expect((await rejection(api.service.linkDamageScenario(projectId, spoofing.id, 'ds-1'))).status).toBe(501)
    expect((await rejection(api.service.linkAttackPath(projectId, spoofing.id, 'ap-1'))).status).toBe(501)
  })

  it('reads the targets from the asset property links of the threat scenario', async () => {
    server.use(
      http.get(threatsOf(ecu.id), () => HttpResponse.json([spoofing])),
      http.get(linksOf(ecu.id), () => HttpResponse.json([
        { id: 'l-1', threat_scenario_id: spoofing.id, asset_cybersecurity_property_id: 'p-i', version: 1 },
        { id: 'l-2', threat_scenario_id: 'another', asset_cybersecurity_property_id: 'p-c', version: 1 },
      ])),
    )
    const { api } = createApi()

    expect((await api.service.relations(projectId, spoofing.id)).targets).toEqual([{ assetId: firmware.id, property: 'I' }])
  })

  it('replaces the targets: removes the old links with their version and adds the new ones', async () => {
    const calls: string[] = []
    let links = [{ id: 'l-1', threat_scenario_id: spoofing.id, asset_cybersecurity_property_id: 'p-i', version: 2 }]
    server.use(
      http.get(threatsOf(ecu.id), () => HttpResponse.json([spoofing])),
      http.get(linksOf(ecu.id), () => HttpResponse.json(links)),
      http.delete(`${linksOf(ecu.id)}/:id`, ({ params, request }) => {
        calls.push(`DELETE ${String(params.id)} ${ifMatch(request)}`)
        links = links.filter((link) => link.id !== params.id)
        return new HttpResponse(null, { status: 204 })
      }),
      http.post(linksOf(ecu.id), async ({ request }) => {
        const body = await request.json() as { threat_scenario_id: string; asset_cybersecurity_property_id: string }
        calls.push(`POST ${JSON.stringify(body)}`)
        const link = { ...body, id: 'l-2', version: 1 }
        links = [...links, link]
        return HttpResponse.json(link, { status: 201 })
      }),
    )
    const { api } = createApi()

    const relations = await api.service.setTargets(projectId, spoofing.id, [{ assetId: firmware.id, property: 'C' }])
    expect(calls).toEqual([
      'DELETE l-1 "2"',
      `POST {"threat_scenario_id":"${spoofing.id}","asset_cybersecurity_property_id":"p-c"}`,
    ])
    expect(relations.targets).toEqual([{ assetId: firmware.id, property: 'C' }])
  })

  it('rejects a target on a property the asset does not have with 422', async () => {
    server.use(
      http.get(threatsOf(ecu.id), () => HttpResponse.json([spoofing])),
      http.get(linksOf(ecu.id), () => HttpResponse.json([])),
    )
    const { api } = createApi()

    expect((await rejection(api.service.setTargets(projectId, spoofing.id, [{ assetId: firmware.id, property: 'A' }]))).status).toBe(422)
  })
})
