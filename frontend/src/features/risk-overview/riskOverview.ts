import type { AttackFeasibility } from '../../api/models/attackPath'
import type { ImpactCategory } from '../../api/models/damageScenario'
import type { ThreatCause, ThreatScenarioRisks, TreatmentOption } from '../../api/models/threatScenario'
import type { EntityRef } from '../../api/models/tree'
import type { RatedImpact } from '../../api/riskMatrix'
import { IMPACT_SCALE } from '../damage-scenarios/impactScale'
import { isRated, riskView } from '../threat-scenarios/riskView'

/** Highest risk of a threat scenario with the inputs that lead to it. */
export interface RatedThreat {
  threat: EntityRef
  risk: number
  impact: RatedImpact
  feasibility: AttackFeasibility
  /** Impact categories with the decisive impact. */
  categories: ImpactCategory[]
  /** Damage scenarios with the highest risk. */
  damageScenarios: EntityRef[]
  /** The most feasible attack path. */
  attackPath: EntityRef
  /** Targeted asset properties that lead to these damage scenarios. */
  causes: ThreatCause[]
  /** Empty while the treatment is open, null if it could not be loaded. */
  treatment: TreatmentOption[] | null
}

/** The threat scenarios of one item: the rated ones from the highest risk down, then those without a risk value. */
export interface ItemRisks {
  item: EntityRef
  rated: RatedThreat[]
  notRated: EntityRef[]
}

/** Field of the matrix or a risk value the list is narrowed to. */
export type RiskFilter = { impact: RatedImpact; feasibility: AttackFeasibility } | { risk: number }

const impactRank = (impact: RatedImpact) => IMPACT_SCALE.findIndex((level) => level.value === impact)

/** Places a threat scenario by its highest risk [RQ-15-16]; null while it has no risk value. */
export function rateThreat(threat: EntityRef, risks: ThreatScenarioRisks, treatment: TreatmentOption[] | null): RatedThreat | null {
  const result = riskView(risks)
  if (result.missing !== null || result.max === null) return null
  const { feasibility, decisive } = result.feasibility
  const groups = result.groups.filter((group) => group.counts && group.max === result.max)
  const top = groups.flatMap((group) => group.rows).filter(isRated).filter((row) => row.risk === result.max)
  // Several impacts can share a risk value; the highest one decides the field in the matrix.
  const [{ impact }] = top.toSorted((a, b) => impactRank(a.impact) - impactRank(b.impact))
  const causes = new Map(groups.flatMap((group) => group.targetedCauses).map((cause) => [`${cause.asset.id}/${cause.property}`, cause]))
  return {
    threat,
    risk: result.max,
    impact,
    feasibility,
    categories: [...new Set(top.filter((row) => row.impact === impact).map((row) => row.category))],
    damageScenarios: groups.map((group) => group.damageScenario),
    attackPath: decisive,
    causes: [...causes.values()],
    treatment,
  }
}

export function compareRisk(a: RatedThreat, b: RatedThreat) {
  return b.risk - a.risk || impactRank(a.impact) - impactRank(b.impact)
}

export function matchesFilter(threat: RatedThreat, filter: RiskFilter | null) {
  if (!filter) return true
  return 'risk' in filter ? threat.risk === filter.risk : threat.impact === filter.impact && threat.feasibility === filter.feasibility
}

/** Rated, but without a treatment decision yet; one that could not be loaded does not count as open. */
export const isTreatmentOpen = (threat: RatedThreat) => threat.treatment?.length === 0

export function isSameFilter(a: RiskFilter | null, b: RiskFilter) {
  if (!a) return false
  if ('risk' in a) return 'risk' in b && a.risk === b.risk
  return !('risk' in b) && a.impact === b.impact && a.feasibility === b.feasibility
}
