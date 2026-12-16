import type { ApiClient } from './client'
import { readAllPages } from './pagination'
import type { components } from './schema'
import { unwrap } from './unwrap'
import { requireVersion } from './versions'

export type TreatmentDecision = components['schemas']['RiskTreatmentDecision']
export type TreatmentDecisionBody = components['schemas']['RiskTreatmentDecisionBody']

const decisions = '/api/v1/threat-scenarios/{threat_scenario_id}/risk-treatment-decisions'
const decision = '/api/v1/threat-scenarios/{threat_scenario_id}/risk-treatment-decisions/{id}'
const risks = '/api/v1/threat-scenarios/{threat_scenario_id}/risk-values'

/** REAL: risk treatment decisions of a threat scenario [RQ-15-17]; a change sends the version that was shown. */
export function createTreatmentDecisionApi(client: ApiClient, threatScenarioId: string) {
  const path = { threat_scenario_id: threatScenarioId }
  return {
    list: (signal?: AbortSignal) => readAllPages(async (query) =>
      (await unwrap(client.GET(decisions, { params: { path, query }, signal }))) ?? [],
    ),
    riskValues: (signal?: AbortSignal) => readAllPages(async (query) =>
      (await unwrap(client.GET(risks, { params: { path, query }, signal }))) ?? [],
    ),
    create: (body: TreatmentDecisionBody) => unwrap(client.POST(decisions, { params: { path }, body })),
    update: async ({ id, version }: Pick<TreatmentDecision, 'id' | 'version'>, body: TreatmentDecisionBody) =>
      unwrap(client.PATCH(decision, { params: { path: { ...path, id } }, headers: requireVersion(version), body })),
    delete: async ({ id, version }: Pick<TreatmentDecision, 'id' | 'version'>) =>
      unwrap(client.DELETE(decision, { params: { path: { ...path, id } }, headers: requireVersion(version) })),
  }
}
