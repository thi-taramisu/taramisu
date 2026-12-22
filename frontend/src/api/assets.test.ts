import { http, HttpResponse } from 'msw'
import { setupServer } from 'msw/node'
import { afterAll, afterEach, beforeAll, describe, expect, it, vi } from 'vitest'
import { createAssetApi } from './assets'
import { createApiClient } from './client'
import { ApiError } from './errors'
import type { AssetRelations } from './models/asset'
import type { ItemDefinition } from './models/item'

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
const firmware = {
  id: 'a1000000-0000-4000-8000-000000000001',
  item_definition_id: ecu.id,
  display_id: 'AS-1',
  version: 4,
  name: 'Firmware',
  description: 'Signed image',
}
const assetsOf = (itemId: string) => `${baseUrl}/api/v1/item-definitions/${itemId}/assets`
const propertiesOf = (itemId: string, assetId: string) => `${assetsOf(itemId)}/${assetId}/cybersecurity-properties`
const ifMatch = (request: Request) => request.headers.get('If-Match') ?? 'no If-Match'

beforeAll(() => server.listen({ onUnhandledFrame: 'error' }))
afterEach(() => server.resetHandlers())
afterAll(() => server.close())

function createApi(items: ItemDefinition[] = [ecu]) {
  const listItems = vi.fn<(projectId: string) => Promise<ItemDefinition[]>>(async () => items)
  const relationsOf = vi.fn<(projectId: string, itemId: string, assetId: string) => Promise<AssetRelations>>(async () => ({ damageScenarios: [], threatScenarios: [] }))
  return { api: createAssetApi(createApiClient({ baseUrl }), listItems, relationsOf), listItems, relationsOf }
}

async function rejection(promise: Promise<unknown>) {
  const error = await promise.then(
    () => { throw new Error('expected a rejection') },
    (reason: unknown) => reason,
  )
  expect(error).toBeInstanceOf(ApiError)
  return error as ApiError
}

/** A backend that keeps versions like the real one; `failOnce` rejects the first matching request. */
function versionedBackend(failOnce: (request: string) => Response | 'lose response' | undefined) {
  let stored = { ...firmware }
  const declared: { id: string; version: number; asset_id: string; property_type: string; description?: string | null }[] = []
  let failed = false
  const failure = (request: string) => {
    const result = failed ? undefined : failOnce(request)
    if (result) failed = true
    return result
  }
  const respond = (request: string, data: typeof firmware) => {
    const result = failure(request)
    return result === 'lose response' ? HttpResponse.error() : result ?? HttpResponse.json(data)
  }
  server.use(
    http.get(assetsOf(ecu.id), () => HttpResponse.json([stored])),
    http.get(`${assetsOf(ecu.id)}/${firmware.id}`, () => respond('GET asset', stored)),
    http.get(propertiesOf(ecu.id, firmware.id), () => HttpResponse.json(declared)),
    http.patch(`${assetsOf(ecu.id)}/${firmware.id}`, async ({ request }) => {
      if (ifMatch(request) !== `"${stored.version}"`) return HttpResponse.json({ status: 412 }, { status: 412 })
      stored = { ...stored, ...(await request.json() as object), version: stored.version + 1 }
      return HttpResponse.json(stored)
    }),
    http.post(propertiesOf(ecu.id, firmware.id), async ({ request }) => {
      const body = await request.json() as { property_type: string; description: string | null }
      if (declared.some((p) => p.property_type === body.property_type)) return HttpResponse.json({ status: 409 }, { status: 409 })
      const result = failure(`POST ${body.property_type}`)
      if (result && result !== 'lose response') return result
      const property = { id: `p-${body.property_type}`, version: 1, asset_id: firmware.id, ...body }
      declared.push(property)
      return result ? HttpResponse.error() : HttpResponse.json(property, { status: 201 })
    }),
  )
  return { declared, get asset() { return stored } }
}

describe('createAssetApi', () => {
  it('lists the assets of an item with their properties in C / I / A order', async () => {
    server.use(
      http.get(assetsOf(ecu.id), () => HttpResponse.json([firmware])),
      http.get(propertiesOf(ecu.id, firmware.id), () =>
        HttpResponse.json([
          { id: 'p-1', version: 1, asset_id: firmware.id, property_type: 'INTEGRITY' },
          { id: 'p-2', version: 2, asset_id: firmware.id, property_type: 'CONFIDENTIALITY', description: 'Keys in the image' },
        ]),
      ),
    )
    const { api } = createApi()

    expect(await api.list(projectId, ecu.id)).toEqual([
      {
        id: firmware.id,
        version: 4,
        item_definition_id: ecu.id,
        code: 'AS-1',
        name: 'Firmware',
        description: 'Signed image',
        identification_source: null,
        properties: [
          { property: 'C', description: 'Keys in the image', id: 'p-2', version: 2 },
          { property: 'I', description: null, id: 'p-1', version: 1 },
        ],
      },
    ])
  })

  it('lists only the names for the tree, without asking for the properties', async () => {
    server.use(http.get(assetsOf(ecu.id), () => HttpResponse.json([firmware])))
    const { api } = createApi()

    expect(await api.names(projectId, ecu.id)).toEqual([{ id: firmware.id, code: 'AS-1', name: 'Firmware' }])
  })

  it('finds the item of an asset that was not listed before in the items of the project', async () => {
    const onGateway = { ...firmware, item_definition_id: gateway.id }
    server.use(
      http.get(assetsOf(ecu.id), () => HttpResponse.json([])),
      http.get(assetsOf(gateway.id), () => HttpResponse.json([onGateway])),
      http.get(`${assetsOf(gateway.id)}/${firmware.id}`, () => HttpResponse.json(onGateway)),
      http.get(propertiesOf(gateway.id, firmware.id), () => HttpResponse.json([])),
    )
    const { api, listItems } = createApi([ecu, gateway])

    expect((await api.service.get(projectId, firmware.id)).item_definition_id).toBe(gateway.id)
    await api.service.get(projectId, firmware.id)
    expect(listItems).toHaveBeenCalledOnce()
  })

  it('looks the item up once when several calls ask for the same unknown asset at the same time', async () => {
    let assetLists = 0
    server.use(
      http.get(assetsOf(ecu.id), () => {
        assetLists += 1
        return HttpResponse.json([firmware])
      }),
      http.get(`${assetsOf(ecu.id)}/${firmware.id}`, () => HttpResponse.json(firmware)),
      http.get(propertiesOf(ecu.id, firmware.id), () => HttpResponse.json([])),
    )
    const { api, listItems } = createApi()

    // As the asset page after a reload: the asset and its relations are loaded together.
    await Promise.all([api.service.get(projectId, firmware.id), api.service.relations(projectId, firmware.id)])
    expect(listItems).toHaveBeenCalledOnce()
    expect(assetLists).toBe(1)
  })

  it('looks the item up again after a failed lookup', async () => {
    let failing = true
    server.use(
      http.get(assetsOf(ecu.id), () => (failing ? HttpResponse.json({ status: 503 }, { status: 503 }) : HttpResponse.json([firmware]))),
      http.get(`${assetsOf(ecu.id)}/${firmware.id}`, () => HttpResponse.json(firmware)),
      http.get(propertiesOf(ecu.id, firmware.id), () => HttpResponse.json([])),
    )
    const { api } = createApi()

    expect((await rejection(api.service.get(projectId, firmware.id))).status).toBe(503)
    failing = false
    expect((await api.service.get(projectId, firmware.id)).name).toBe('Firmware')
  })

  it('rejects an asset that is in none of the items of the project with 404', async () => {
    server.use(http.get(assetsOf(ecu.id), () => HttpResponse.json([])))
    const { api } = createApi()

    expect((await rejection(api.service.get(projectId, firmware.id))).status).toBe(404)
  })

  it('creates the asset with the trimmed name and then its properties', async () => {
    const requests: unknown[] = []
    server.use(
      http.post(assetsOf(ecu.id), async ({ request }) => {
        requests.push(await request.json())
        return HttpResponse.json({ ...firmware, description: null }, { status: 201 })
      }),
      http.post(propertiesOf(ecu.id, firmware.id), async ({ request }) => {
        const body = (await request.json()) as object
        requests.push(body)
        return HttpResponse.json({ id: crypto.randomUUID(), asset_id: firmware.id, ...body }, { status: 201 })
      }),
      http.get(propertiesOf(ecu.id, firmware.id), () =>
        HttpResponse.json([
          { id: 'p-1', asset_id: firmware.id, property_type: 'CONFIDENTIALITY' },
          { id: 'p-2', asset_id: firmware.id, property_type: 'AVAILABILITY' },
        ]),
      ),
    )
    const { api } = createApi()

    const created = await api.create(projectId, ecu.id, { name: '  Firmware ', properties: ['A', 'C'] })
    expect(requests).toEqual([{ name: 'Firmware' }, { property_type: 'CONFIDENTIALITY' }, { property_type: 'AVAILABILITY' }])
    expect(created.properties.map((p) => p.property)).toEqual(['C', 'A'])
  })

  it('changes the fields and removes, changes and adds properties one by one with the versions that were shown', async () => {
    const calls: string[] = []
    server.use(
      http.get(assetsOf(ecu.id), () => HttpResponse.json([firmware])),
      http.patch(`${assetsOf(ecu.id)}/${firmware.id}`, async ({ request }) => {
        calls.push(`PATCH asset ${ifMatch(request)} ${JSON.stringify(await request.json())}`)
        return HttpResponse.json(firmware)
      }),
      http.get(`${assetsOf(ecu.id)}/${firmware.id}`, () => HttpResponse.json(firmware)),
      http.get(propertiesOf(ecu.id, firmware.id), () =>
        HttpResponse.json([
          { id: 'p-i', version: 2, asset_id: firmware.id, property_type: 'INTEGRITY', description: 'old' },
          { id: 'p-a', version: 3, asset_id: firmware.id, property_type: 'AVAILABILITY' },
        ]),
      ),
      http.delete(`${propertiesOf(ecu.id, firmware.id)}/:id`, ({ params, request }) => {
        calls.push(`DELETE ${String(params.id)} ${ifMatch(request)}`)
        return new HttpResponse(null, { status: 204 })
      }),
      http.patch(`${propertiesOf(ecu.id, firmware.id)}/:id`, async ({ params, request }) => {
        calls.push(`PATCH ${String(params.id)} ${ifMatch(request)} ${JSON.stringify(await request.json())}`)
        return HttpResponse.json({})
      }),
      http.post(propertiesOf(ecu.id, firmware.id), async ({ request }) => {
        calls.push(`POST ${ifMatch(request)} ${JSON.stringify(await request.json())}`)
        return HttpResponse.json({}, { status: 201 })
      }),
    )
    const { api } = createApi()
    const [shown] = await api.list(projectId, ecu.id)

    await api.service.update(projectId, firmware.id, {
      name: ' Firmware image ',
      properties: [
        { property: 'C', description: null },
        { property: 'I', description: 'new' },
      ],
    }, shown)
    expect(calls).toEqual([
      'PATCH asset "4" {"name":"Firmware image"}',
      'PATCH p-i "2" {"description":"new"}',
      'DELETE p-a "3"',
      'POST no If-Match {"property_type":"CONFIDENTIALITY","description":null}',
    ])
  })

  it('stops at a changed asset and leaves its properties untouched', async () => {
    let propertyWritten = false
    server.use(
      http.get(assetsOf(ecu.id), () => HttpResponse.json([firmware])),
      http.get(propertiesOf(ecu.id, firmware.id), () => HttpResponse.json([])),
      http.patch(`${assetsOf(ecu.id)}/${firmware.id}`, () =>
        HttpResponse.json({ status: 412, title: 'Precondition Failed' }, { status: 412 })),
      http.post(propertiesOf(ecu.id, firmware.id), () => {
        propertyWritten = true
        return HttpResponse.json({}, { status: 201 })
      }),
    )
    const { api } = createApi()
    const [shown] = await api.list(projectId, ecu.id)

    const update = api.service.update(projectId, firmware.id, { name: 'Firmware', properties: [{ property: 'A', description: null }] }, shown)
    expect((await rejection(update)).status).toBe(412)
    expect(propertyWritten).toBe(false)
  })

  const twoProperties = {
    name: 'Firmware image',
    properties: [{ property: 'C' as const, description: 'keys' }, { property: 'I' as const, description: null }],
  }

  it('reports what is saved before a request fails, so trying again continues from there', async () => {
    const backend = versionedBackend((request) => request === 'POST INTEGRITY' ? new HttpResponse(null, { status: 503 }) : undefined)
    const { api } = createApi()
    let [seen] = await api.list(projectId, ecu.id)
    const save = () => api.service.update(projectId, firmware.id, twoProperties, seen, (saved) => { seen = saved })

    expect((await rejection(save())).status).toBe(503)
    expect(seen).toMatchObject({ name: 'Firmware image', version: 5, properties: [{ property: 'C', description: 'keys', id: 'p-CONFIDENTIALITY', version: 1 }] })

    expect((await save()).properties.map((p) => p.property)).toEqual(['C', 'I'])
    expect(backend.declared).toHaveLength(2)
  })

  it('still rejects a change by someone else after a partial save', async () => {
    const backend = versionedBackend((request) => request === 'POST INTEGRITY' ? new HttpResponse(null, { status: 503 }) : undefined)
    const { api } = createApi()
    let [seen] = await api.list(projectId, ecu.id)
    const save = () => api.service.update(projectId, firmware.id, twoProperties, seen, (saved) => { seen = saved })
    await rejection(save())
    // Someone else saves the asset in between.
    await api.service.update(projectId, firmware.id, { name: 'Bootloader' })

    expect((await rejection(save())).status).toBe(412)
    expect(backend.asset.name).toBe('Bootloader')
  })

  it('takes a property as declared if only the answer to its request was lost', async () => {
    const backend = versionedBackend((request) => request === 'POST INTEGRITY' ? 'lose response' : undefined)
    const { api } = createApi()
    let [seen] = await api.list(projectId, ecu.id)
    const save = () => api.service.update(projectId, firmware.id, twoProperties, seen, (saved) => { seen = saved })
    await expect(save()).rejects.toThrow('fetch failed')

    expect((await save()).properties.map((p) => p.property)).toEqual(['C', 'I'])
    expect(backend.declared).toHaveLength(2)
  })

  it('keeps the conflict if someone else declared the property with another description', async () => {
    const backend = versionedBackend(() => undefined)
    const { api } = createApi()
    const [shown] = await api.list(projectId, ecu.id)
    backend.declared.push({ id: 'p-other', version: 1, asset_id: firmware.id, property_type: 'INTEGRITY', description: 'theirs' })

    expect((await rejection(api.service.update(projectId, firmware.id, twoProperties, shown))).status).toBe(409)
    expect(backend.declared.find((p) => p.property_type === 'INTEGRITY')?.description).toBe('theirs')
  })

  it('is saved although reading the asset afterwards fails', async () => {
    versionedBackend((request) => request === 'GET asset' ? new HttpResponse(null, { status: 503 }) : undefined)
    const { api } = createApi()
    const [shown] = await api.list(projectId, ecu.id)

    const saved = await api.service.update(projectId, firmware.id, twoProperties, shown)
    expect(saved).toMatchObject({ name: 'Firmware image', version: 5, properties: [{ property: 'C' }, { property: 'I' }] })
  })

  it('does not change the asset itself when only its properties change', async () => {
    let assetPatched = false
    server.use(
      http.get(assetsOf(ecu.id), () => HttpResponse.json([firmware])),
      http.patch(`${assetsOf(ecu.id)}/${firmware.id}`, () => {
        assetPatched = true
        return HttpResponse.json(firmware)
      }),
      http.get(`${assetsOf(ecu.id)}/${firmware.id}`, () => HttpResponse.json(firmware)),
      http.get(propertiesOf(ecu.id, firmware.id), () => HttpResponse.json([])),
      http.post(propertiesOf(ecu.id, firmware.id), () => HttpResponse.json({}, { status: 201 })),
    )
    const { api } = createApi()

    await api.service.update(projectId, firmware.id, { properties: [{ property: 'A', description: null }] })
    expect(assetPatched).toBe(false)
  })

  it('deletes the version of the asset that was shown and forgets its item', async () => {
    let deleted: string | null = null
    server.use(
      http.get(assetsOf(ecu.id), () => HttpResponse.json(deleted ? [] : [firmware])),
      http.delete(`${assetsOf(ecu.id)}/${firmware.id}`, ({ request }) => {
        deleted = request.headers.get('If-Match')
        return new HttpResponse(null, { status: 204 })
      }),
    )
    const { api } = createApi()

    await api.service.delete(projectId, firmware.id, 4)
    expect(deleted).toBe('"4"')
    expect((await rejection(api.service.get(projectId, firmware.id))).status).toBe(404)
  })

  it('reads the relations of an asset of a real project from the scenarios of its item', async () => {
    server.use(http.get(assetsOf(ecu.id), () => HttpResponse.json([firmware])))
    const { api, relationsOf } = createApi()
    const relations = { damageScenarios: [{ id: 'ds-1', code: 'DS-1', name: 'Brakes fail', linkedProperties: ['I' as const] }], threatScenarios: [] }
    relationsOf.mockResolvedValueOnce(relations)

    expect(await api.service.relations(projectId, firmware.id)).toEqual(relations)
    expect(relationsOf).toHaveBeenCalledWith(projectId, ecu.id, firmware.id)
  })

  it('rejects with the status and detail of the backend', async () => {
    server.use(
      http.post(assetsOf(ecu.id), () =>
        HttpResponse.json({ status: 422, title: 'Unprocessable Entity', detail: 'name must not be blank' }, { status: 422 }),
      ),
    )
    const { api } = createApi()

    const error = await rejection(api.create(projectId, ecu.id, { name: 'x', properties: [] }))
    expect([error.status, error.message]).toEqual([422, 'name must not be blank'])
  })
})
