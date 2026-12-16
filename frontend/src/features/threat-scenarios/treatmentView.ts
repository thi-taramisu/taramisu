import type { TFunction } from 'i18next'
import { BadgeCheck, Ban, Handshake, TrendingDown, type LucideIcon } from 'lucide-react'
import type { ImpactCategory } from '../../api/models/damageScenario'
import type { ThreatScenarioRisks, TreatmentDecision, TreatmentOption } from '../../api/models/threatScenario'
import type { EntityRef } from '../../api/models/tree'
import type { RatedImpact } from '../../api/riskMatrix'
import { IMPACT_CATEGORIES, categoryLabel } from '../damage-scenarios/impactScale'
import { formatEntityId } from '../workspace/entities'

/** The treatment options of [RQ-15-17]; sharing and retaining are recorded as a cybersecurity claim (15.9.2 NOTE). */
export const TREATMENT_OPTIONS: readonly { value: TreatmentOption; icon: LucideIcon; needsClaim: boolean }[] = [
  { value: 'AVOIDING', icon: Ban, needsClaim: false },
  { value: 'REDUCING', icon: TrendingDown, needsClaim: false },
  { value: 'SHARING', icon: Handshake, needsClaim: true },
  { value: 'RETAINING', icon: BadgeCheck, needsClaim: true },
]

/** A risk value with what it stands for, and the decisions on it. */
export interface RiskToTreat {
  id: string
  score: number
  damageScenario: EntityRef
  category: ImpactCategory
  impact: RatedImpact
  decisions: TreatmentDecision[]
}

/** Short name of a risk for labels, e.g. "DS-1 Safety". */
export const riskName = (t: TFunction, { damageScenario, category }: RiskToTreat) => `${formatEntityId(damageScenario.code)} ${t(categoryLabel(category) ?? '')}`

/** The risks of a threat scenario from the highest down, and the decisions that belong to none of them. */
export function treatmentView({ damageScenarios, riskValues }: ThreatScenarioRisks, decisions: TreatmentDecision[]) {
  const risks = damageScenarios.flatMap(({ id, code, name, impactRatings }) => IMPACT_CATEGORIES.flatMap(({ value: category }): RiskToTreat[] => {
    const rating = impactRatings.find((entry) => entry.impact_category === category)
    const value = riskValues.find((entry) => entry.impact_rating_id === rating?.id)
    if (!value || !rating?.rating_value || rating.rating_value === 'OMITTED') return []
    return [{
      id: value.id, score: value.risk_score, damageScenario: { id, code, name }, category, impact: rating.rating_value,
      decisions: decisions.filter((decision) => decision.risk_value_id === value.id),
    }]
  })).toSorted((a, b) => b.score - a.score)
  return { risks, unassigned: decisions.filter((decision) => !risks.some((risk) => risk.id === decision.risk_value_id)) }
}
