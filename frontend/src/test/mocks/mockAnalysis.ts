import type { ItemAnalysis } from '../../api/models/analysis'
import type { ThreatScenarioService } from '../../api/services/threatScenarios'
import { findItem, linkedThreatScenarios, titleRef, type StoredItem } from './mockStore'

/** MOCK: everything below an item, put together from the stored data as `src/api/itemAnalysis.ts` does from the backend. */
export function createMockAnalysis(db: Map<string, StoredItem>, threatScenarios: ThreatScenarioService) {
  return async (projectId: string, itemId: string): Promise<ItemAnalysis> => {
    const entry = findItem(db, projectId, itemId)
    const threats = await Promise.all(entry.threatScenarios.map(async (threat) => {
      const risks = await threatScenarios.risks(projectId, threat.id)
      const decisions = entry.treatmentDecisions.filter((decision) => decision.threat_scenario_id === threat.id)
      return { ...titleRef(threat), risks, decisions: decisions.map((row) => ({ option: row.treatment_option, riskValueId: row.risk_value_id ?? null })) }
    }))
    return structuredClone({
      item: { id: itemId, code: '', name: entry.item.name },
      definition: entry.item,
      assets: entry.assets.map(({ id, code, name, properties }) => ({ id, code, name, properties })),
      damageScenarios: entry.damageScenarios.map((damage) => ({
        ...titleRef(damage),
        causes: entry.damageScenarioLinks.filter((link) => link.damage_scenario_id === damage.id).map((link) => ({ assetId: link.asset_id, property: link.property })),
        threatScenarioIds: linkedThreatScenarios(entry, damage.id).map((threat) => threat.id),
        impactRatings: entry.impactRatings.filter((rating) => rating.damage_scenario_id === damage.id),
      })),
      threatScenarios: threats,
      attackPaths: entry.attackPaths.map((path) => ({
        ...titleRef(path),
        rated: entry.attackFeasibilityRatings.some((rating) => rating.attack_path_id === path.id && rating.feasibility_rating !== null),
      })),
    })
  }
}
