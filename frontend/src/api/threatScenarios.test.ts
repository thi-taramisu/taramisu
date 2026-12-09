import { http, HttpResponse } from 'msw'
import { setupServer } from 'msw/node'
import { afterAll, afterEach, beforeAll, describe, expect, it, vi } from 'vitest'
import type { AssetApi } from './assets'
import { createApiClient } from './client'
import { ApiError } from './errors'
import type { ImpactRating } from './models/damageScenario'
import type { ItemDefinition } from './models/item'
import type { ThreatLink, ThreatLinkRoute, ThreatLinks } from './threatLinks'
import { createThreatScenarioApi, type ThreatScenarioDependencies } from './threatScenarios'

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
const causesOf = (itemId: string) => `${baseUrl}/api/v1/item-definitions/${itemId}/damage-scenario-asset-properties`
const linksOf = (itemId: string) => `${baseUrl}/api/v1/item-definitions/${itemId}/threat-scenario-asset-properties`
const ifMatch = (request: Request) => request.headers.get('If-Match') ?? 'no If-Match'

beforeAll(() => server.listen({ onUnhandledFrame: 'error' }))
afterEach(() => server.resetHandlers())
afterAll(() => server.close())

const brakeFailure = { id: 'd1000000-0000-4000-8000-000000000001', code: 'DS-1', title: 'Brakes fail' }
const lockedDoors = { id: 'd1000000-0000-4000-8000-000000000002', code: 'DS-2', title: 'Doors stay locked' }
const injection = { id: 'c1000000-0000-4000-8000-000000000001', code: 'AP-1', title: 'Inject via OBD' }

/** In-memory link routes; `./threatLinks.test.ts` covers their requests. */
function fakeLinks(): ThreatLinks & { stored: { damageScenarios: ThreatLink[]; attackPaths: ThreatLink[] } } {
  const stored = { damageScenarios: [] as ThreatLink[], attackPaths: [] as ThreatLink[] }
  const route = (kind: keyof typeof stored): ThreatLinkRoute => ({
    list: async () => stored[kind],
    add: async (_itemId, threatScenarioId, otherId) => {
      stored[kind] = [...stored[kind], { id: `${kind}-${stored[kind].length + 1}`, threatScenarioId, otherId }]
    },
    remove: async (_itemId, threatScenarioId, otherId) => {
      stored[kind] = stored[kind].filter((link) => !(link.threatScenarioId === threatScenarioId && link.otherId === otherId))
    },
  })
  return { damageScenarios: route('damageScenarios'), attackPaths: route('attackPaths'), stored }
}

function createApi(items: ItemDefinition[] = [ecu]) {
  const listItems = vi.fn<(projectId: string) => Promise<ItemDefinition[]>>(async () => items)
  const assets = { list: vi.fn<AssetApi['list']>(async () => [firmware]) }
  const links = fakeLinks()
  const damageScenarios = {
    list: vi.fn<ThreatScenarioDependencies['damageScenarios']['list']>(async () => [brakeFailure, lockedDoors]),
    impactRatings: vi.fn<ThreatScenarioDependencies['damageScenarios']['impactRatings']>(async (_projectId, id): Promise<ImpactRating[]> => id === brakeFailure.id
      ? [{ id: 'ir-1', version: 1, damage_scenario_id: id, impact_category: 'SAFETY', rating_value: 'SEVERE', omission_or_rating_rationale: null, is_omitted_by_pm_15_07: false, reused_from_functional_safety: false }]
      : []),
  }
  const attackPaths = { list: vi.fn<ThreatScenarioDependencies['attackPaths']['list']>(async () => [injection]) }
  const api = createThreatScenarioApi(createApiClient({ baseUrl }), listItems, { assets, links, damageScenarios, attackPaths })
  return { api, listItems, assets, links, damageScenarios, attackPaths }
}

/**
 * Stubs the routes of the ECU: its threat scenarios, the targets (threat scenario asset property links) and the
 * causes (damage scenario asset property links), and records the target writes.
 */
function stubEcu({ threats = [spoofing], targets = [] as TargetLink[], causes = [] as CauseLink[] } = {}) {
  const stored = { targets: [...targets], writes: [] as string[] }
  server.use(
    http.get(threatsOf(ecu.id), () => HttpResponse.json(threats)),
    http.get(linksOf(ecu.id), () => HttpResponse.json(stored.targets)),
    http.get(causesOf(ecu.id), () => HttpResponse.json(causes)),
    http.delete(`${linksOf(ecu.id)}/:id`, ({ params, request }) => {
      stored.writes.push(`DELETE ${String(params.id)} ${ifMatch(request)}`)
      stored.targets = stored.targets.filter((link) => link.id !== params.id)
      return new HttpResponse(null, { status: 204 })
    }),
    http.post(linksOf(ecu.id), async ({ request }) => {
      const body = await request.json() as Omit<TargetLink, 'id' | 'version'>
      stored.writes.push(`POST ${body.threat_scenario_id} ${body.asset_cybersecurity_property_id}`)
      const link = { ...body, id: `l-${stored.targets.length + 10}`, version: 1 }
      stored.targets = [...stored.targets, link]
      return HttpResponse.json(link, { status: 201 })
    }),
  )
  return stored
}

type TargetLink = { id: string; threat_scenario_id: string; asset_cybersecurity_property_id: string; version: number }
type CauseLink = { id: string; damage_scenario_id: string; asset_cybersecurity_property_id: string; version: number }
/** Firmware integrity leads to the brake failure, firmware confidentiality to the locked doors. */
const causes: CauseLink[] = [
  { id: 'c-1', damage_scenario_id: brakeFailure.id, asset_cybersecurity_property_id: 'p-i', version: 1 },
  { id: 'c-2', damage_scenario_id: lockedDoors.id, asset_cybersecurity_property_id: 'p-c', version: 1 },
]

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

  it('creates the threat scenario linked to the chosen damage scenarios of its item', async () => {
    server.use(http.post(threatsOf(ecu.id), () => HttpResponse.json(spoofing, { status: 201 })))
    const { api, links } = createApi()

    await api.service.create(projectId, { item_definition_id: ecu.id, title: 'Spoofed', damage_scenario_ids: [brakeFailure.id, lockedDoors.id] })
    expect(links.stored.damageScenarios.map((link) => [link.threatScenarioId, link.otherId]))
      .toEqual([[spoofing.id, brakeFailure.id], [spoofing.id, lockedDoors.id]])
  })

  it('rejects damage scenarios of another item or given twice with 422, before creating anything', async () => {
    let created = false
    server.use(http.post(threatsOf(ecu.id), () => { created = true; return HttpResponse.json(spoofing, { status: 201 }) }))
    const { api } = createApi()

    const elsewhere = api.service.create(projectId, { item_definition_id: ecu.id, title: 'Spoofed', damage_scenario_ids: ['ds-elsewhere'] })
    expect((await rejection(elsewhere)).status).toBe(422)
    const twice = api.service.create(projectId, { item_definition_id: ecu.id, title: 'Spoofed', damage_scenario_ids: [brakeFailure.id, brakeFailure.id] })
    expect((await rejection(twice)).status).toBe(422)
    expect(created).toBe(false)
  })

  it('deletes the new threat scenario with its version again when a link fails, and keeps the link error', async () => {
    let deleted: string | null = null
    server.use(
      http.post(threatsOf(ecu.id), () => HttpResponse.json(spoofing, { status: 201 })),
      http.delete(`${threatsOf(ecu.id)}/${spoofing.id}`, ({ request }) => { deleted = ifMatch(request); return new HttpResponse(null, { status: 204 }) }),
    )
    const { api, links } = createApi()
    links.damageScenarios.add = async () => { throw new ApiError(409, 'Conflict') }

    const create = api.service.create(projectId, { item_definition_id: ecu.id, title: 'Spoofed', damage_scenario_ids: [brakeFailure.id] })
    expect((await rejection(create)).status).toBe(409)
    expect(deleted).toBe('"3"')
  })

  it('refuses to change or delete without the version that was shown with 428, without asking the backend', async () => {
    stubEcu()
    const { api } = createApi()

    // Only the list of the owner lookup is stubbed: a write would fail the test.
    expect((await rejection(api.service.update(projectId, spoofing.id, { title: 'Forged' }))).status).toBe(428)
    expect((await rejection(api.service.delete(projectId, spoofing.id))).status).toBe(428)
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

  it('reads the risks the backend calculated with the impact ratings, targeted causes and attack paths they come from', async () => {
    const value = { id: 'r-1', threat_scenario_id: spoofing.id, impact_rating_id: 'ir-1', risk_score: 4, determination_method: 'RISK_MATRIX', version: 1 }
    stubEcu({ causes, targets: [{ id: 'l-1', threat_scenario_id: spoofing.id, asset_cybersecurity_property_id: 'p-i', version: 1 }] })
    server.use(http.get(`${baseUrl}/api/v1/threat-scenarios/${spoofing.id}/risks`, () => HttpResponse.json({
      attack_paths: [{ id: injection.id, feasibility_rating: 'HIGH', is_partial_early_stage: false }],
      feasibility: { rating: 'HIGH', attack_path_id: injection.id },
      max_risk_score: 4,
      risk_values: [value],
    })))
    const { api, links } = createApi()
    await links.damageScenarios.add(ecu.id, spoofing.id, brakeFailure.id)
    await links.attackPaths.add(ecu.id, spoofing.id, injection.id)

    expect(await api.service.risks(projectId, spoofing.id)).toEqual({
      damageScenarios: [{
        id: brakeFailure.id,
        code: 'DS-1',
        name: 'Brakes fail',
        targetedCauses: [{ asset: { id: firmware.id, code: 'AS-1', name: 'Firmware' }, property: 'I' }],
        impactRatings: [{ id: 'ir-1', impact_category: 'SAFETY', rating_value: 'SEVERE' }],
      }],
      attackPaths: [{ id: injection.id, code: 'AP-1', name: 'Inject via OBD', feasibility: 'HIGH', isPartial: false }],
      feasibility: { rating: 'HIGH', attackPathId: injection.id },
      riskValues: [value],
    })
  })

  it('reads nothing of the other types for the risks of a threat scenario without links', async () => {
    stubEcu()
    server.use(http.get(`${baseUrl}/api/v1/threat-scenarios/${spoofing.id}/risks`, () => HttpResponse.json({ attack_paths: [], risk_values: [] })))
    const { api, damageScenarios, attackPaths, assets } = createApi()

    expect(await api.service.risks(projectId, spoofing.id)).toEqual({ damageScenarios: [], attackPaths: [], feasibility: null, riskValues: [] })
    expect(damageScenarios.list).not.toHaveBeenCalled()
    expect(attackPaths.list).not.toHaveBeenCalled()
    expect(assets.list).not.toHaveBeenCalled()
  })

  it('rejects the risks of a threat scenario of another project with 404, without asking for them', async () => {
    server.use(http.get(threatsOf(ecu.id), () => HttpResponse.json([])))
    const { api } = createApi()

    expect((await rejection(api.service.risks(projectId, spoofing.id))).status).toBe(404)
  })

  it('reads the linked damage scenarios with the asset properties that lead to them, and the linked attack paths', async () => {
    stubEcu({ causes })
    const { api, links } = createApi()
    await links.damageScenarios.add(ecu.id, spoofing.id, brakeFailure.id)
    await links.damageScenarios.add(ecu.id, 'another', lockedDoors.id)
    await links.attackPaths.add(ecu.id, spoofing.id, injection.id)

    expect(await api.service.relations(projectId, spoofing.id)).toEqual({
      damageScenarios: [{ id: brakeFailure.id, code: 'DS-1', name: 'Brakes fail', causes: [{ asset: { id: firmware.id, code: 'AS-1', name: 'Firmware' }, property: 'I' }] }],
      attackPaths: [{ id: injection.id, code: 'AP-1', name: 'Inject via OBD' }],
      targets: [],
    })
  })

  it('links and unlinks damage scenarios and attack paths', async () => {
    stubEcu({ causes })
    const { api, links } = createApi()

    expect((await api.service.linkDamageScenario(projectId, spoofing.id, brakeFailure.id)).damageScenarios.map((ds) => ds.id)).toEqual([brakeFailure.id])
    expect((await api.service.linkAttackPath(projectId, spoofing.id, injection.id)).attackPaths.map((path) => path.id)).toEqual([injection.id])
    expect((await api.service.unlinkAttackPath(projectId, spoofing.id, injection.id)).attackPaths).toEqual([])
    expect((await api.service.unlinkDamageScenario(projectId, spoofing.id, brakeFailure.id)).damageScenarios).toEqual([])
    expect(links.stored).toEqual({ damageScenarios: [], attackPaths: [] })
  })

  it('removes the targets that no longer lead to a linked damage scenario when one is unlinked', async () => {
    const stored = stubEcu({
      causes,
      targets: [
        { id: 'l-1', threat_scenario_id: spoofing.id, asset_cybersecurity_property_id: 'p-i', version: 2 },
        { id: 'l-2', threat_scenario_id: spoofing.id, asset_cybersecurity_property_id: 'p-c', version: 1 },
      ],
    })
    const { api, links } = createApi()
    await links.damageScenarios.add(ecu.id, spoofing.id, brakeFailure.id)
    await links.damageScenarios.add(ecu.id, spoofing.id, lockedDoors.id)

    const relations = await api.service.unlinkDamageScenario(projectId, spoofing.id, brakeFailure.id)
    expect(stored.writes).toEqual(['DELETE l-1 "2"'])
    expect(relations.targets).toEqual([{ assetId: firmware.id, property: 'C' }])
  })

  it('reads the targets from the asset property links of the threat scenario, only those that lead to a linked damage scenario', async () => {
    stubEcu({
      causes,
      targets: [
        { id: 'l-1', threat_scenario_id: spoofing.id, asset_cybersecurity_property_id: 'p-i', version: 1 },
        // Left over: confidentiality only leads to the locked doors, which are not linked.
        { id: 'l-2', threat_scenario_id: spoofing.id, asset_cybersecurity_property_id: 'p-c', version: 1 },
        { id: 'l-3', threat_scenario_id: 'another', asset_cybersecurity_property_id: 'p-i', version: 1 },
      ],
    })
    const { api, links } = createApi()
    await links.damageScenarios.add(ecu.id, spoofing.id, brakeFailure.id)

    expect((await api.service.relations(projectId, spoofing.id)).targets).toEqual([{ assetId: firmware.id, property: 'I' }])
  })

  it('keeps an unlink that succeeded when removing the targets that no longer lead anywhere fails', async () => {
    stubEcu({ causes, targets: [{ id: 'l-1', threat_scenario_id: spoofing.id, asset_cybersecurity_property_id: 'p-i', version: 1 }] })
    server.use(http.delete(`${linksOf(ecu.id)}/:id`, () => HttpResponse.json({ status: 503, title: 'Unavailable' }, { status: 503 })))
    const { api, links } = createApi()
    await links.damageScenarios.add(ecu.id, spoofing.id, brakeFailure.id)

    const relations = await api.service.unlinkDamageScenario(projectId, spoofing.id, brakeFailure.id)
    expect(relations).toMatchObject({ damageScenarios: [], targets: [] })
    expect(links.stored.damageScenarios).toEqual([])
  })

  it('replaces the targets: removes the old links with their version and adds the new ones', async () => {
    const stored = stubEcu({ causes, targets: [{ id: 'l-1', threat_scenario_id: spoofing.id, asset_cybersecurity_property_id: 'p-i', version: 2 }] })
    const { api, links } = createApi()
    await links.damageScenarios.add(ecu.id, spoofing.id, brakeFailure.id)
    await links.damageScenarios.add(ecu.id, spoofing.id, lockedDoors.id)

    const relations = await api.service.setTargets(projectId, spoofing.id, [{ assetId: firmware.id, property: 'C' }])
    expect(stored.writes).toEqual(['DELETE l-1 "2"', `POST ${spoofing.id} p-c`])
    expect(relations.targets).toEqual([{ assetId: firmware.id, property: 'C' }])
  })

  it('rejects a target on a property the asset does not have, or that leads to no linked damage scenario, with 422 and changes none', async () => {
    const stored = stubEcu({ causes, targets: [{ id: 'l-1', threat_scenario_id: spoofing.id, asset_cybersecurity_property_id: 'p-i', version: 1 }] })
    const { api, links } = createApi()
    await links.damageScenarios.add(ecu.id, spoofing.id, brakeFailure.id)

    expect((await rejection(api.service.setTargets(projectId, spoofing.id, [{ assetId: firmware.id, property: 'A' }]))).status).toBe(422)
    // Confidentiality only leads to the locked doors, which are not linked.
    expect((await rejection(api.service.setTargets(projectId, spoofing.id, [{ assetId: firmware.id, property: 'C' }]))).status).toBe(422)
    expect(stored.writes).toEqual([])
  })

  it('reads the relations of every asset of an item at once, as the example project derives them', async () => {
    stubEcu({
      causes,
      targets: [
        { id: 'l-1', threat_scenario_id: spoofing.id, asset_cybersecurity_property_id: 'p-i', version: 1 },
        // Left over: confidentiality only leads to the locked doors, which the threat scenario does not lead to.
        { id: 'l-2', threat_scenario_id: spoofing.id, asset_cybersecurity_property_id: 'p-c', version: 1 },
      ],
    })
    const { api, links } = createApi()
    await links.damageScenarios.add(ecu.id, spoofing.id, brakeFailure.id)

    expect((await api.assetRelations(projectId, ecu.id)).get(firmware.id)).toEqual({
      damageScenarios: [
        { id: brakeFailure.id, code: 'DS-1', name: 'Brakes fail', linkedProperties: ['I'] },
        { id: lockedDoors.id, code: 'DS-2', name: 'Doors stay locked', linkedProperties: ['C'] },
      ],
      threatScenarios: [{ id: spoofing.id, code: 'TS-1', name: 'Spoofed CAN message', targetedProperties: ['I'], damageScenarioIds: [brakeFailure.id] }],
    })
  })
})
