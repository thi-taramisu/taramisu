import type { AttackFeasibility } from '../../api/models/attackPath'
import type { ImpactCategory } from '../../api/models/damageScenario'
import type { AnalysedThreat, ItemAnalysis } from '../../api/models/analysis'
import type { ThreatCause, TreatmentOption } from '../../api/models/threatScenario'
import type { EntityRef } from '../../api/models/tree'
import { RISK_MATRIX, type RatedImpact } from '../../api/riskMatrix'
import { IMPACT_SCALE } from '../damage-scenarios/impactScale'
import { isRated, riskView, type RatedFeasibility, type RiskGroup } from '../threat-scenarios/riskView'

/** Open work that can still change a risk value. */
export type Uncertainty =
  | { kind: 'PARTIAL_PATH' | 'UNRATED_PATH'; attackPath: EntityRef }
  | { kind: 'UNTARGETED_DAMAGE'; damageScenario: EntityRef }
  | { kind: 'UNRATED_IMPACT'; damageScenario: EntityRef; categories: ImpactCategory[] }

/** Selected treatment options; open until every risk value has a decision [RQ-15-17]. */
export interface Treatment {
  options: TreatmentOption[]
  open: boolean
}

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
  treatment: Treatment
  /** Empty once nothing open can change the risk value. */
  uncertainties: Uncertainty[]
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

/** Only what can change the value in the risk matrix: with a negligible impact, for example, the feasibility makes no difference. */
function uncertaintiesOf(risk: number, impact: RatedImpact, { feasibility, decisive, unrated }: RatedFeasibility, groups: RiskGroup[]): Uncertainty[] {
  const pathCanChange = RISK_MATRIX[impact].VERY_LOW !== RISK_MATRIX[impact].HIGH
  const pathCanRaise = RISK_MATRIX[impact].HIGH > risk && feasibility !== 'HIGH'
  const impactCanRaise = RISK_MATRIX.SEVERE[feasibility] > risk
  const highest = groups.filter((group) => group.max === risk)
  return [
    // Removing a link that is in doubt only lowers the value if no other damage scenario has it too.
    ...(highest.every(({ targetedCauses }) => targetedCauses.length === 0) ? highest.map(({ damageScenario }) => ({ kind: 'UNTARGETED_DAMAGE' as const, damageScenario })) : []),
    ...(decisive.isPartial && pathCanChange ? [{ kind: 'PARTIAL_PATH' as const, attackPath: decisive }] : []),
    ...(pathCanRaise ? unrated.map((attackPath) => ({ kind: 'UNRATED_PATH' as const, attackPath })) : []),
    ...(impactCanRaise ? groups : []).flatMap(({ damageScenario, rows }) => {
      const categories = rows.filter((row) => row.state === 'NOT_RATED').map((row) => row.category)
      return categories.length ? [{ kind: 'UNRATED_IMPACT' as const, damageScenario, categories }] : []
    }),
  ]
}

/**
 * A decision without a risk value decides none of them: the backend clears the reference when the risk value disappears and
 * does not restore it, so it cannot be told from a decision made for the whole threat scenario. The treatment stays partly open.
 */
function treatmentOf({ risks, decisions }: AnalysedThreat): Treatment {
  const decided = (riskValueId: string) => decisions.some((decision) => decision.riskValueId === riskValueId)
  return { options: [...new Set(decisions.map(({ option }) => option))], open: !risks.riskValues.every(({ id }) => decided(id)) }
}

/** Places a threat scenario by its highest risk [RQ-15-16]; null while it has no risk value. */
export function rateThreat(threat: AnalysedThreat): RatedThreat | null {
  const result = riskView(threat.risks)
  if (result.missing !== null || result.max === null) return null
  const { feasibility, decisive } = result.feasibility
  const groups = result.groups.filter((group) => group.max === result.max)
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
    treatment: treatmentOf(threat),
    uncertainties: uncertaintiesOf(result.max, impact, result.feasibility, result.groups),
  }
}

/** Linked damage scenarios that none of the targets leads to [RQ-15-03]. Their risk values count, but the link is in doubt. */
export const untargetedDamage = ({ risks }: AnalysedThreat): EntityRef[] => risks.damageScenarios.filter(({ targetedCauses }) => targetedCauses.length === 0)

/** Sorts the threat scenarios of an item by what is known about their risk. */
export function itemRisks({ item, threatScenarios }: Pick<ItemAnalysis, 'item' | 'threatScenarios'>): ItemRisks {
  const result: ItemRisks = { item, rated: [], notRated: [] }
  for (const threat of threatScenarios) {
    const row = rateThreat(threat)
    if (row) result.rated.push(row)
    else result.notRated.push(threat)
  }
  result.rated.sort(compareRisk)
  return result
}

export function compareRisk(a: RatedThreat, b: RatedThreat) {
  return b.risk - a.risk || impactRank(a.impact) - impactRank(b.impact)
}

export function matchesFilter(threat: RatedThreat, filter: RiskFilter | null) {
  if (!filter) return true
  return 'risk' in filter ? threat.risk === filter.risk : threat.impact === filter.impact && threat.feasibility === filter.feasibility
}

/** Whether a risk value still needs a decision. */
export const isTreatmentOpen = (threat: RatedThreat) => threat.treatment.open

export function isSameFilter(a: RiskFilter | null, b: RiskFilter) {
  if (!a) return false
  if ('risk' in a) return 'risk' in b && a.risk === b.risk
  return !('risk' in b) && a.impact === b.impact && a.feasibility === b.feasibility
}
