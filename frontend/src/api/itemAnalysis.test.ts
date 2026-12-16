import { http, HttpResponse } from 'msw'
import { setupServer } from 'msw/node'
import { afterAll, afterEach, beforeAll, describe, expect, it } from 'vitest'
import { createApiClient } from './client'
import { createItemApi } from './items'
import { createMockItemApi } from './mocks/mockItemApi'

const baseUrl = 'http://api.test'
const projectId = '6f1c2a34-5b6d-4e7f-8a9b-0c1d2e3f4a5b'
const item = { id: 'item-1', tara_project_id: projectId, display_id: 'IT-1', version: 1, name: 'Brake ECU', scope_type: 'ITEM', boundary: 'ECU', created_at: '2026-12-14T08:00:00Z' }
const inItem = `${baseUrl}/api/v1/item-definitions/${item.id}`
const inThreat = `${baseUrl}/api/v1/threat-scenarios`
const server = setupServer()

beforeAll(() => server.listen({ onUnhandledFrame: 'error' }))
afterEach(() => server.resetHandlers())
afterAll(() => server.close())

const element = (id: string, code: string, name: string) => ({ id, display_id: code, item_definition_id: item.id, version: 1, name, title: name })
const path = { is_partial_early_stage: false, initial_rating_method: 'ATTACK_POTENTIAL' }
const riskValue = { id: 'rv-1', threat_scenario_id: 'ts-1', impact_rating_id: 'ir-1', risk_score: 4, determination_method: 'RISK_MATRIX', version: 1 }
const notFound = () => HttpResponse.json({ title: 'Not Found' }, { status: 404 })

/** DS-1 comes from AS-1 / I and is reached by TS-1 through AP-1; TS-2 has no attack path, AP-2 and AP-3 no threat scenario. */
function stub() {
  const requests: string[] = []
  const lists: Record<string, unknown[]> = {
    assets: [element('as-1', 'AS-1', 'Firmware')],
    'assets/as-1/cybersecurity-properties': [
      { id: 'p-i', asset_id: 'as-1', version: 1, property_type: 'INTEGRITY' },
      { id: 'p-a', asset_id: 'as-1', version: 1, property_type: 'AVAILABILITY' },
    ],
    'damage-scenarios': [element('ds-1', 'DS-1', 'Brakes fail')],
    'damage-scenarios/ds-1/impact-ratings': [{ id: 'ir-1', damage_scenario_id: 'ds-1', version: 1, impact_category: 'SAFETY', rating_value: 'SEVERE' }],
    'threat-scenarios': [element('ts-1', 'TS-1', 'Forged update'), element('ts-2', 'TS-2', 'Replay')],
    'attack-paths': [{ ...element('ap-1', 'AP-1', 'USB'), ...path }, { ...element('ap-2', 'AP-2', 'OBD'), ...path }, { ...element('ap-3', 'AP-3', 'Cloud'), ...path }],
    'damage-scenario-asset-properties': [{ id: 'dp-1', version: 1, damage_scenario_id: 'ds-1', asset_cybersecurity_property_id: 'p-i' }],
    'threat-scenario-asset-properties': [{ id: 'tp-1', version: 1, threat_scenario_id: 'ts-1', asset_cybersecurity_property_id: 'p-i' }],
    'threat-damage-links': [{ id: 'td-1', threat_scenario_id: 'ts-1', damage_scenario_id: 'ds-1' }],
    'threat-attack-path-links': [{ id: 'ta-1', threat_scenario_id: 'ts-1', attack_path_id: 'ap-1' }],
  }
  server.use(
    http.get(`${baseUrl}/api/v1/projects/${projectId}/item-definitions/${item.id}`, () => HttpResponse.json(item)),
    ...Object.entries(lists).map(([route, rows]) => http.get(`${inItem}/${route}`, () => {
      requests.push(route)
      return HttpResponse.json(rows)
    })),
    http.get(`${inItem}/attack-paths/:id/feasibility-rating`, ({ params }) => {
      requests.push(`rating ${String(params.id)}`)
      return params.id === 'ap-2' ? HttpResponse.json({ id: 'fr-2', attack_path_id: 'ap-2', rating_method: 'ATTACK_POTENTIAL', feasibility_rating: 'LOW', version: 1 }) : notFound()
    }),
    http.get(`${inThreat}/:id/risks`, ({ params }) => {
      requests.push(`risks ${String(params.id)}`)
      return HttpResponse.json({
        attack_paths: [{ id: 'ap-1', feasibility_rating: 'MEDIUM', is_partial_early_stage: true }],
        feasibility: { rating: 'MEDIUM', attack_path_id: 'ap-1' }, risk_values: [riskValue], max_risk_score: 4,
      })
    }),
    http.get(`${inThreat}/:id/risk-treatment-decisions`, ({ params }) => {
      requests.push(`decisions ${String(params.id)}`)
      return HttpResponse.json([
        { id: 'rd-1', threat_scenario_id: 'ts-1', version: 1, treatment_option: 'REDUCING', risk_value_id: 'rv-1' },
        { id: 'rd-2', threat_scenario_id: 'ts-1', version: 1, treatment_option: 'SHARING' },
      ])
    }),
  )
  return requests
}

const load = () => createItemApi(createApiClient({ baseUrl }), createMockItemApi()).content.analysis(projectId, item.id)

describe('analysis of an item from the backend', () => {
  it('puts the elements, links, ratings, risks and decisions together', async () => {
    stub()
    const analysis = await load()

    expect(analysis.item).toEqual({ id: 'item-1', code: '', name: 'Brake ECU' })
    expect(analysis.definition.boundary).toBe('ECU')
    expect(analysis.assets).toEqual([{ id: 'as-1', code: 'AS-1', name: 'Firmware', properties: ['I', 'A'] }])
    const impactRatings = [{ id: 'ir-1', impact_category: 'SAFETY', rating_value: 'SEVERE' }]
    expect(analysis.damageScenarios).toEqual([
      { id: 'ds-1', code: 'DS-1', name: 'Brakes fail', causes: [{ assetId: 'as-1', property: 'I' }], threatScenarioIds: ['ts-1'], impactRatings },
    ])
    expect(analysis.threatScenarios[0]).toEqual({
      id: 'ts-1', code: 'TS-1', name: 'Forged update',
      risks: {
        damageScenarios: [{ id: 'ds-1', code: 'DS-1', name: 'Brakes fail', impactRatings, targetedCauses: [{ asset: { id: 'as-1', code: 'AS-1', name: 'Firmware' }, property: 'I' }] }],
        attackPaths: [{ id: 'ap-1', code: 'AP-1', name: 'USB', feasibility: 'MEDIUM', isPartial: true }],
        feasibility: { rating: 'MEDIUM', attackPathId: 'ap-1' },
        riskValues: [riskValue],
      },
      decisions: [{ option: 'REDUCING', riskValueId: 'rv-1' }, { option: 'SHARING', riskValueId: null }],
    })
    expect(analysis.threatScenarios[1]).toMatchObject({ id: 'ts-2', risks: { damageScenarios: [], attackPaths: [], feasibility: null, riskValues: [] }, decisions: [] })
    expect(analysis.attackPaths.map(({ code, rated }) => [code, rated])).toEqual([['AP-1', true], ['AP-2', true], ['AP-3', false]])
  })

  it('reads every list once and asks per element only where needed', async () => {
    const requests = stub()
    await load()

    expect(new Set(requests).size).toBe(requests.length)
    // TS-2 has no attack path, and the risks of TS-1 tell the rating of AP-1.
    expect(requests.filter((request) => request.includes(' ')).toSorted()).toEqual(['decisions ts-1', 'rating ap-2', 'rating ap-3', 'risks ts-1'])
  })

  it('rejects instead of leaving out what cannot be loaded', async () => {
    stub()
    server.use(http.get(`${inThreat}/:id/risk-treatment-decisions`, () => HttpResponse.json({ title: 'Internal Server Error' }, { status: 500 })))

    await expect(load()).rejects.toMatchObject({ status: 500 })
  })

  it('reads nothing of an item that is not in the project', async () => {
    const requests = stub()
    server.use(http.get(`${baseUrl}/api/v1/projects/${projectId}/item-definitions/${item.id}`, notFound))

    await expect(load()).rejects.toMatchObject({ status: 404 })
    expect(requests).toEqual([])
  })
})
