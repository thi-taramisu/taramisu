import type { ApiClient } from './client'
import type { TreatmentDecision, TreatmentDecisionBody } from './models/threatScenario'
import { readAllPages } from './pagination'
import { unwrap } from './unwrap'
import { requireVersion } from './versions'

const decisions = '/api/v1/threat-scenarios/{threat_scenario_id}/risk-treatment-decisions'
const decision = '/api/v1/threat-scenarios/{threat_scenario_id}/risk-treatment-decisions/{id}'

/** REAL: risk treatment decisions of a threat scenario [RQ-15-17]; a change sends the version that was shown. */
export function createTreatmentDecisionApi(client: ApiClient) {
  return {
    list: (threatScenarioId: string) => readAllPages(async (query) =>
      (await unwrap(client.GET(decisions, { params: { path: { threat_scenario_id: threatScenarioId }, query } }))) ?? [],
    ),
    create: (threatScenarioId: string, body: TreatmentDecisionBody) =>
      unwrap(client.POST(decisions, { params: { path: { threat_scenario_id: threatScenarioId } }, body })),
    update: async ({ id, threat_scenario_id, version }: TreatmentDecision, body: TreatmentDecisionBody) =>
      unwrap(client.PATCH(decision, { params: { path: { threat_scenario_id, id } }, headers: requireVersion(version), body })),
    delete: async ({ id, threat_scenario_id, version }: TreatmentDecision): Promise<void> => {
      await unwrap(client.DELETE(decision, { params: { path: { threat_scenario_id, id } }, headers: requireVersion(version) }))
    },
  }
}
