import { http, HttpResponse } from 'msw'
import { setupServer } from 'msw/node'
import { afterAll, afterEach, beforeAll, describe, expect, it } from 'vitest'
import { createApiClient } from './client'
import { createItemApi } from './items'
import type { ImpactRatingBody } from './models/damageScenario'

const origin = 'http://api.test'
const projectId = 'project-real'
const itemId = 'item-real'
const item = { id: itemId, tara_project_id: projectId, name: 'Battery', scope_type: 'ITEM', created_at: '2026-11-24' }
const base = `${origin}/api/v1/item-definitions/${itemId}`
const scenario = { display_id: 'DS-1', version: 1, id: 'damage-real', item_definition_id: itemId, title: 'Battery fire' }
let scenarios: (typeof scenario)[] = []
let storedRatings: (ImpactRatingBody & { id: string; damage_scenario_id: string; version: number })[] = []
let propertyLinks: { id: string; damage_scenario_id: string; asset_cybersecurity_property_id: string; version: number }[] = []
const server = setupServer()
beforeAll(() => server.listen({ onUnhandledFrame: 'error' }))
afterEach(() => {
  server.resetHandlers()
  scenarios = []
  storedRatings = []
  propertyLinks = []
})
afterAll(() => server.close())

function api() {
  server.use(
    http.get(`${origin}/api/v1/projects/${projectId}/item-definitions`, () => HttpResponse.json([item])),
    http.get(`${origin}/api/v1/projects/${projectId}/item-definitions/${itemId}`, () => HttpResponse.json(item)),
    http.get(`${base}/damage-scenarios`, () => HttpResponse.json(scenarios)),
    http.post(`${base}/damage-scenarios`, async ({ request }) => {
      const body = (await request.json()) as { title: string }
      scenarios.push({ ...scenario, title: body.title })
      return HttpResponse.json(scenarios[0], { status: 201 })
    }),
    http.get(`${base}/damage-scenarios/${scenario.id}`, () => scenarios[0] ? HttpResponse.json(scenarios[0]) : HttpResponse.json({ title: 'Not found' }, { status: 404 })),
    http.patch(`${base}/damage-scenarios/${scenario.id}`, async ({ request }) => {
      expect(request.headers.get('If-Match')).toBe('"1"')
      scenarios[0] = { ...scenarios[0], ...((await request.json()) as object) }
      return HttpResponse.json(scenarios[0])
    }),
    http.delete(`${base}/damage-scenarios/${scenario.id}`, ({ request }) => {
      expect(request.headers.get('If-Match')).toBe('"1"')
      scenarios = []
      return new HttpResponse(null, { status: 204 })
    }),
    http.get(`${base}/damage-scenarios/${scenario.id}/impact-ratings`, () => HttpResponse.json(storedRatings)),
    http.post(`${base}/damage-scenarios/${scenario.id}/impact-ratings`, async ({ request }) => {
      const body = (await request.json()) as ImpactRatingBody
      const row = { ...body, version: 1, id: `rating-${body.impact_category}`, damage_scenario_id: scenario.id }
      storedRatings.push(row)
      return HttpResponse.json(row, { status: 201 })
    }),
    http.put(`${base}/damage-scenarios/${scenario.id}/impact-ratings/:id`, async ({ request, params }) => {
      expect(request.headers.get('If-Match')).toBe('"1"')
      const body = (await request.json()) as ImpactRatingBody
      const row = { ...body, version: 2, id: String(params.id), damage_scenario_id: scenario.id }
      storedRatings = storedRatings.map((r) => (r.id === row.id ? row : r))
      return HttpResponse.json(row)
    }),
    http.get(`${base}/assets`, () =>
      HttpResponse.json([{ id: 'asset-real', display_id: 'AS-1', item_definition_id: itemId, name: 'Firmware' }]),
    ),
    http.get(`${base}/assets/asset-real/cybersecurity-properties`, () =>
      HttpResponse.json([{ id: 'property-real', asset_id: 'asset-real', property_type: 'INTEGRITY' }]),
    ),
    // As the backend: only the list names the asset of the linked property.
    http.get(`${base}/damage-scenario-asset-properties`, () =>
      HttpResponse.json(propertyLinks.map((link) => ({ ...link, asset_id: 'asset-real', asset_name: 'Firmware' }))),
    ),
    http.post(`${base}/damage-scenario-asset-properties`, async ({ request }) => {
      const body = (await request.json()) as Omit<(typeof propertyLinks)[number], 'id'>
      const row = { ...body, version: 1, id: 'link-real' }
      propertyLinks.push(row)
      return HttpResponse.json(row, { status: 201 })
    }),
    http.delete(`${base}/damage-scenario-asset-properties/:id`, ({ request }) => {
      expect(request.headers.get('If-Match')).toBe('"1"')
      propertyLinks = []
      return new HttpResponse(null, { status: 204 })
    }),
    http.get(`${base}/threat-damage-links`, () => HttpResponse.json([])),
    http.get(`${base}/threat-attack-path-links`, () => HttpResponse.json([])),
    http.get(`${base}/attack-paths`, () => HttpResponse.json([])),
    http.get(`${base}/threat-scenarios`, () => HttpResponse.json([])),
    http.get(`${base}/threat-scenario-asset-properties`, () => HttpResponse.json([])),
  )
  return createItemApi(createApiClient({ baseUrl: origin }))
}
const safety: ImpactRatingBody = {
  impact_category: 'SAFETY',
  rating_value: 'SEVERE',
  is_omitted_by_pm_15_07: false,
  omission_or_rating_rationale: null,
  reused_from_functional_safety: false,
}

describe('damage scenario backend integration', () => {
  it('creates, reads, patches and deletes a scenario through its item-scoped endpoints', async () => {
    const service = api().damageScenarios
    const created = await service.create(projectId, {
      title: ' Battery fire ',
      item_definition_id: itemId,
      asset_properties: [],
    })
    expect(created).toMatchObject({ title: 'Battery fire', code: 'DS-1', road_user_harm_description: null })
    expect(await service.get(projectId, created.id)).toEqual(created)
    expect(await service.update(projectId, created.id, { title: 'Fire risk', expectedVersion: 1 })).toMatchObject({ title: 'Fire risk' })
    await service.delete(projectId, created.id, 1)
    await expect(service.get(projectId, created.id)).rejects.toMatchObject({ status: 404 })
  })
  it('adds scenarios to the live item tree without inventing display IDs', async () => {
    const service = api()
    scenarios = [scenario]
    expect(await service.content.unassigned(projectId, itemId)).toEqual([
      { type: 'damage-scenarios', id: scenario.id, name: scenario.title, code: 'DS-1' },
    ])
  })
  it('shows linked scenarios below their asset, an attack path without threat scenario as unassigned, sharing the tree load', async () => {
    const service = api()
    scenarios = [scenario]
    propertyLinks = [{ id: 'link-real', damage_scenario_id: scenario.id, asset_cybersecurity_property_id: 'property-real', version: 1 }]
    let loads = 0
    server.use(
      http.get(`${base}/damage-scenarios`, () => { loads++; return HttpResponse.json(scenarios) }),
      http.get(`${base}/attack-paths`, () => HttpResponse.json([{
        id: 'path-real', item_definition_id: itemId, display_id: 'AP-1', title: 'Firmware alteration',
        version: 1, initial_rating_method: 'ATTACK_POTENTIAL', is_partial_early_stage: true,
      }])),
    )
    const [children, unassigned] = await Promise.all([
      service.content.children(projectId, itemId), service.content.unassigned(projectId, itemId),
    ])
    expect(children).toEqual([
      {
        type: 'assets', id: 'asset-real', name: 'Firmware', code: 'AS-1',
        children: [{ type: 'damage-scenarios', id: scenario.id, name: scenario.title, code: 'DS-1' }],
      },
    ])
    expect(unassigned).toEqual([{ type: 'attack-paths', id: 'path-real', name: 'Firmware alteration', code: 'AP-1' }])
    expect(loads).toBe(1)
  })
  it('nests a linked scenario without reading the properties of the assets', async () => {
    const service = api()
    scenarios = [scenario]
    propertyLinks = [{ id: 'link-real', damage_scenario_id: scenario.id, asset_cybersecurity_property_id: 'property-real', version: 1 }]
    let reads = 0
    server.use(http.get(`${base}/assets/asset-real/cybersecurity-properties`, () => { reads++; return HttpResponse.json([]) }))

    const [asset] = await service.content.children(projectId, itemId)
    expect(asset.children?.map((node) => node.id)).toEqual([scenario.id])
    expect(await service.content.unassigned(projectId, itemId)).toEqual([])
    expect(reads).toBe(0)
  })
  it('creates ratings, updates them without duplicates, and clears a rating', async () => {
    const service = api().damageScenarios
    scenarios = [scenario]
    expect(await service.updateImpactRatings(projectId, scenario.id, [safety])).toMatchObject([
      { rating_value: 'SEVERE' },
    ])
    expect(
      await service.updateImpactRatings(projectId, scenario.id, [{ ...safety, rating_value: null, expectedVersion: 1 }]),
    ).toMatchObject([{ rating_value: null }])
    expect(storedRatings).toHaveLength(1)
  })
  it('uses cybersecurity-property IDs and reuses a link when the action is retried', async () => {
    const service = api().damageScenarios
    scenarios = [scenario]
    await service.linkAsset(projectId, scenario.id, 'asset-real', ['I'])
    const related = await service.linkAsset(projectId, scenario.id, 'asset-real', ['I'])
    expect(propertyLinks).toHaveLength(1)
    expect(propertyLinks[0].asset_cybersecurity_property_id).toBe('property-real')
    expect(related.assets[0].linkedProperties).toEqual(['I'])
    expect((await service.unlinkAsset(projectId, scenario.id, 'asset-real')).assets).toEqual([])
  })
  it('adds only missing links and keeps one that was added in the meantime', async () => {
    const service = api().damageScenarios
    scenarios = [scenario]
    server.use(http.get(`${base}/assets/asset-real/cybersecurity-properties`, () => HttpResponse.json([
      { id: 'property-real', asset_id: 'asset-real', property_type: 'INTEGRITY' },
      { id: 'property-other', asset_id: 'asset-real', property_type: 'AVAILABILITY' },
    ])))
    const other = { id: 'link-other', damage_scenario_id: scenario.id, asset_cybersecurity_property_id: 'property-other', version: 1 }
    propertyLinks = [other]

    await service.addAssetLinks(projectId, scenario.id, 'asset-real', ['I'])
    const related = await service.addAssetLinks(projectId, scenario.id, 'asset-real', ['I'])
    expect(propertyLinks).toEqual([other, expect.objectContaining({ asset_cybersecurity_property_id: 'property-real' })])
    expect(related.assets[0].linkedProperties).toEqual(['I', 'A'])
  })
  it('rejects a scenario outside the accessible project', async () => {
    const service = api().damageScenarios
    scenarios = [scenario]
    server.use(http.get(`${origin}/api/v1/projects/${projectId}/item-definitions`, () => HttpResponse.json([])))
    await expect(service.update(projectId, scenario.id, { title: 'Forbidden', expectedVersion: 1 })).rejects.toMatchObject({ status: 404 })
  })
  it('propagates authorization failures without falling back to mock data', async () => {
    const service = api().damageScenarios
    server.use(
      http.get(`${origin}/api/v1/projects/${projectId}/item-definitions`, () =>
        HttpResponse.json({ title: 'Forbidden', expectedVersion: 1 }, { status: 403 }),
      ),
    )
    await expect(service.get(projectId, scenario.id)).rejects.toMatchObject({ status: 403 })
  })
  it('removes a new scenario if its initial asset links cannot be saved', async () => {
    const service = api().damageScenarios
    server.use(
      http.post(`${base}/damage-scenario-asset-properties`, () =>
        HttpResponse.json({ title: 'Failed' }, { status: 500 }),
      ),
    )
    await expect(
      service.create(projectId, {
        title: 'Fire',
        item_definition_id: itemId,
        asset_properties: [{ asset_id: 'asset-real', property: 'I' }],
      }),
    ).rejects.toMatchObject({ status: 500 })
    expect(scenarios).toEqual([])
  })
  it('reports the created scenario if it can neither be linked nor removed again', async () => {
    const service = api().damageScenarios
    server.use(
      http.post(`${base}/damage-scenario-asset-properties`, () => HttpResponse.json({ title: 'Failed' }, { status: 500 })),
      http.delete(`${base}/damage-scenarios/${scenario.id}`, () => HttpResponse.json({ title: 'Failed' }, { status: 503 })),
    )
    await expect(service.create(projectId, {
      title: 'Fire', item_definition_id: itemId, asset_properties: [{ asset_id: 'asset-real', property: 'I' }],
    })).rejects.toMatchObject({ name: 'CreatedWithoutLinksError', status: 500, created: { id: scenario.id, code: 'DS-1' } })
  })
  it('reports the original failure if the created scenario is already gone', async () => {
    const service = api().damageScenarios
    server.use(
      http.post(`${base}/damage-scenario-asset-properties`, () => HttpResponse.json({ title: 'Failed' }, { status: 500 })),
      http.delete(`${base}/damage-scenarios/${scenario.id}`, () => HttpResponse.json({ title: 'Not found' }, { status: 404 })),
    )
    await expect(service.create(projectId, {
      title: 'Fire', item_definition_id: itemId, asset_properties: [{ asset_id: 'asset-real', property: 'I' }],
    })).rejects.toMatchObject({ name: 'ApiError', status: 500 })
  })
  it('links a property that was declared after the assets were read', async () => {
    const service = api().damageScenarios
    scenarios = [scenario]
    let declared: { id: string; asset_id: string; property_type: string }[] = []
    server.use(http.get(`${base}/assets/asset-real/cybersecurity-properties`, () => HttpResponse.json(declared)))
    await service.relations(projectId, scenario.id)
    // Declared elsewhere, e.g. in another tab, so nothing invalidates the cache of this one.
    declared = [{ id: 'property-real', asset_id: 'asset-real', property_type: 'INTEGRITY' }]

    await service.create(projectId, { title: 'Fire', item_definition_id: itemId, asset_properties: [{ asset_id: 'asset-real', property: 'I' }] })
    expect(propertyLinks).toEqual([expect.objectContaining({ asset_cybersecurity_property_id: 'property-real' })])
  })
  it('loads all pages of damage scenarios', async () => {
    const service = api()
    const rows = Array.from({ length: 101 }, (_, index) => ({ ...scenario, id: `damage-${index}` }))
    server.use(
      http.get(`${base}/damage-scenarios`, ({ request }) => {
        const offset = Number(new URL(request.url).searchParams.get('offset'))
        return HttpResponse.json(rows.slice(offset, offset + 100))
      }),
    )
    expect(await service.content.damageScenarios(projectId, itemId)).toHaveLength(101)
  })
  it('retries a partially saved rating set without creating duplicate categories', async () => {
    const service = api().damageScenarios
    scenarios = [scenario]
    let fail = true
    server.use(
      http.post(`${base}/damage-scenarios/${scenario.id}/impact-ratings`, async ({ request }) => {
        const body = (await request.json()) as ImpactRatingBody
        if (body.impact_category === 'FINANCIAL' && fail) {
          fail = false
          return HttpResponse.json({ title: 'Temporary failure' }, { status: 500 })
        }
        const row = { ...body, version: 1, id: `rating-${body.impact_category}`, damage_scenario_id: scenario.id }
        storedRatings.push(row)
        return HttpResponse.json(row, { status: 201 })
      }),
    )
    const values = [safety, { ...safety, impact_category: 'FINANCIAL' as const }]
    await expect(service.updateImpactRatings(projectId, scenario.id, values)).rejects.toMatchObject({ status: 500 })
    expect(await service.updateImpactRatings(projectId, scenario.id, values.map((value) => ({ ...value, expectedVersion: storedRatings.find((row) => row.impact_category === value.impact_category)?.version })))).toHaveLength(2)
    expect(storedRatings.filter((row) => row.impact_category === 'SAFETY')).toHaveLength(1)
  })
})


describe('optimistic concurrency', () => {
  it('keeps the displayed scenario version and propagates a stale-edit rejection', async () => {
    const service = api().damageScenarios
    scenarios = [scenario]
    server.use(http.patch(`${base}/damage-scenarios/${scenario.id}`, async ({ request }) => {
      expect(request.headers.get('If-Match')).toBe('"0"')
      expect(await request.json()).toEqual({ title: 'Stale edit' })
      return HttpResponse.json({ title: 'Precondition Failed' }, { status: 412 })
    }))
    await expect(service.update(projectId, scenario.id, { title: 'Stale edit', expectedVersion: 0 }))
      .rejects.toMatchObject({ status: 412 })
    expect(scenarios[0].title).toBe('Battery fire')
  })

  it('uses the displayed rating version instead of overwriting a newer rating', async () => {
    const service = api().damageScenarios
    scenarios = [scenario]
    await service.updateImpactRatings(projectId, scenario.id, [safety])
    server.use(http.put(`${base}/damage-scenarios/${scenario.id}/impact-ratings/:id`, async ({ request }) => {
      expect(request.headers.get('If-Match')).toBe('"0"')
      expect(await request.json()).not.toHaveProperty('expectedVersion')
      return HttpResponse.json({ title: 'Precondition Failed' }, { status: 412 })
    }))
    await expect(service.updateImpactRatings(projectId, scenario.id, [{ ...safety, expectedVersion: 0 }]))
      .rejects.toMatchObject({ status: 412 })
  })

  it('uses the displayed version when deleting', async () => {
    const service = api().damageScenarios
    scenarios = [scenario]
    server.use(http.delete(`${base}/damage-scenarios/${scenario.id}`, ({ request }) => {
      expect(request.headers.get('If-Match')).toBe('"0"')
      return HttpResponse.json({ title: 'Precondition Failed' }, { status: 412 })
    }))
    await expect(service.delete(projectId, scenario.id, 0)).rejects.toMatchObject({ status: 412 })
    expect(scenarios).toHaveLength(1)
  })
})


describe('review regressions', () => {
  it('unlinks a threat beyond the first page', async () => {
    const service = api().damageScenarios
    const rows = Array.from({ length: 101 }, (_, i) => ({ id: `link-${i}`, damage_scenario_id: scenario.id, threat_scenario_id: `threat-${i}` }))
    let removed = ''
    server.use(
      http.get(`${base}/threat-damage-links`, ({ request }) => {
        const offset = Number(new URL(request.url).searchParams.get('offset'))
        return HttpResponse.json(rows.filter((row) => row.id !== removed).slice(offset, offset + 100))
      }),
      http.delete(`${base}/threat-damage-links/:id`, ({ params, request }) => {
        // Threat damage links have no version.
        expect(request.headers.get('If-Match')).toBeNull()
        removed = String(params.id)
        return new HttpResponse(null, { status: 204 })
      }),
    )
    await service.unlinkThreatScenario(projectId, scenario.id, 'threat-100', itemId)
    expect(removed).toBe('link-100')
  })

  describe('removes threat scenario targets that no longer lead to a linked damage scenario', () => {
    const target = { id: 'target-real', threat_scenario_id: 'threat-real', asset_cybersecurity_property_id: 'property-real', version: 3 }
    let targets: (typeof target)[] = []
    let threatLinks: { id: string; threat_scenario_id: string; damage_scenario_id: string }[] = []
    function stubThreat(deleteTarget = (): Response => {
      targets = []
      return new HttpResponse(null, { status: 204 })
    }) {
      scenarios = [scenario]
      targets = [target]
      threatLinks = [{ id: 'threat-link', threat_scenario_id: 'threat-real', damage_scenario_id: scenario.id }]
      propertyLinks = [{ id: 'link-real', damage_scenario_id: scenario.id, asset_cybersecurity_property_id: 'property-real', version: 1 }]
      server.use(
        http.get(`${base}/threat-damage-links`, () => HttpResponse.json(threatLinks)),
        http.delete(`${base}/threat-damage-links/:id`, () => {
          threatLinks = []
          return new HttpResponse(null, { status: 204 })
        }),
        http.get(`${base}/threat-scenario-asset-properties`, () => HttpResponse.json(targets)),
        http.delete(`${base}/threat-scenario-asset-properties/${target.id}`, ({ request }) => {
          expect(request.headers.get('If-Match')).toBe('"3"')
          return deleteTarget()
        }),
      )
    }

    it('after the asset property is unlinked', async () => {
      const service = api().damageScenarios
      stubThreat()
      await service.unlinkAsset(projectId, scenario.id, 'asset-real', itemId)
      expect(targets).toEqual([])
    })

    it('after the threat scenario is unlinked', async () => {
      const service = api().damageScenarios
      stubThreat()
      await service.unlinkThreatScenario(projectId, scenario.id, 'threat-real', itemId)
      expect(targets).toEqual([])
    })

    it('after the damage scenario is deleted, keeping the delete if the cleanup fails', async () => {
      const service = api().damageScenarios
      stubThreat(() => HttpResponse.json({ title: 'Unavailable' }, { status: 503 }))
      server.use(http.delete(`${base}/damage-scenarios/${scenario.id}`, () => {
        // The backend removes the links of a deleted damage scenario.
        scenarios = []
        propertyLinks = []
        threatLinks = []
        return new HttpResponse(null, { status: 204 })
      }))
      await expect(service.delete(projectId, scenario.id, 1)).resolves.toBeUndefined()
      expect(scenarios).toEqual([])
      expect(targets).toEqual([target])
    })

    it('keeps a target that still leads to the damage scenario', async () => {
      const service = api().damageScenarios
      stubThreat()
      await service.unlinkThreatScenario(projectId, scenario.id, 'threat-other', itemId)
      expect(targets).toEqual([target])
    })
  })

  it('requires original versions before any scenario or rating write', async () => {
    const service = api().damageScenarios
    scenarios = [scenario]
    let writes = 0
    server.use(http.all(`${base}/damage-scenarios/${scenario.id}`, ({ request }) => {
      if (request.method === 'GET') return HttpResponse.json(scenario)
      writes++
      return HttpResponse.json(scenario)
    }))
    await expect(service.update(projectId, scenario.id, { title: 'Unsafe' }, itemId)).rejects.toMatchObject({ status: 428 })
    await expect(service.delete(projectId, scenario.id, undefined, itemId)).rejects.toMatchObject({ status: 428 })
    await service.updateImpactRatings(projectId, scenario.id, [safety], itemId)
    await expect(service.updateImpactRatings(projectId, scenario.id, [safety], itemId)).rejects.toMatchObject({ status: 428 })
    expect(writes).toBe(0)
    expect(storedRatings[0].version).toBe(1)
  })

  it('preserves the initial linking error if cleanup also fails', async () => {
    const service = api().damageScenarios
    server.use(
      http.post(`${base}/damage-scenario-asset-properties`, () => HttpResponse.json({ title: 'Link rejected' }, { status: 422 })),
      http.delete(`${base}/damage-scenarios/${scenario.id}`, () => HttpResponse.json({ title: 'Cleanup failed' }, { status: 503 })),
    )
    await expect(service.create(projectId, { title: 'Fire', item_definition_id: itemId, asset_properties: [{ asset_id: 'asset-real', property: 'I' }] })).rejects.toMatchObject({ status: 422 })
    expect(scenarios).toHaveLength(1)
  })

  it('uses item hints and cached asset metadata instead of rescanning the project', async () => {
    const service = api().damageScenarios
    scenarios = [scenario]
    let propertyReads = 0
    server.use(
      http.get(`${origin}/api/v1/projects/${projectId}/item-definitions`, () => { throw new Error('Project scan must not run') }),
      http.get(`${base}/damage-scenarios`, () => { throw new Error('Scenario scan must not run') }),
      http.get(`${base}/assets/asset-real/cybersecurity-properties`, () => {
        propertyReads++
        return HttpResponse.json([])
      }),
    )
    await service.get(projectId, scenario.id, itemId)
    await service.update(projectId, scenario.id, { title: 'Updated', expectedVersion: 1 }, itemId)
    await service.relations(projectId, scenario.id, itemId)
    await service.relations(projectId, scenario.id, itemId)
    expect(propertyReads).toBe(1)
  })
})
