import type { ProjectSummary } from '../models/project'
import type { StoredItem } from './mockStore'
import { threatRisks } from './mockThreatScenarios'

/** In-memory equivalent of ListTaraProjects, using the example's current links and ratings. */
export function summarizeMockProject(entries: StoredItem[]): ProjectSummary {
  const summary: ProjectSummary = {
    items: entries.length, assets: 0, damages: 0, threats: 0, paths: 0,
    items_with_assets: 0, assets_with_damage: 0, damages_with_threats: 0, threats_with_paths: 0,
    max_risk: null, unrated: 0, risk_counts: [0, 0, 0, 0, 0],
  }
  for (const entry of entries) {
    summary.assets += entry.assets.length
    summary.damages += entry.damageScenarios.length
    summary.threats += entry.threatScenarios.length
    summary.paths += entry.attackPaths.length
    if (entry.assets.length) summary.items_with_assets++
    summary.assets_with_damage += new Set(entry.damageScenarioLinks.map(link => link.asset_id)).size
    summary.damages_with_threats += new Set(entry.threatDamageLinks.map(link => link.damage_scenario_id)).size
    summary.threats_with_paths += new Set(entry.threatAttackPathLinks.map(link => link.threat_scenario_id)).size
    for (const threat of entry.threatScenarios) {
      const { riskValues } = threatRisks(entry, threat.id)
      if (riskValues.length) {
        const highest = Math.max(...riskValues.map(value => value.risk_score))
        summary.risk_counts[highest - 1]++
        summary.max_risk = Math.max(summary.max_risk ?? 0, highest)
      } else {
        summary.unrated++
      }
    }
  }
  return summary
}
