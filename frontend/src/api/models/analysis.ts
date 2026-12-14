import type { CiaProperty } from './asset'
import type { ImpactRating } from './damageScenario'
import type { ItemDefinition } from './item'
import type { ThreatScenarioRisks, TreatmentOption } from './threatScenario'
import type { EntityRef } from './tree'

// Everything below an item in one piece, for the views of the whole project (Coverage, Risk Overview).

/** Risk treatment decision [RQ-15-17] for one risk value; without one if it names none or its risk value is gone. */
export interface TreatmentDecision {
  option: TreatmentOption
  riskValueId: string | null
}

/** A threat scenario with its risks and the decisions on them. */
export interface AnalysedThreat extends EntityRef {
  risks: ThreatScenarioRisks
  decisions: TreatmentDecision[]
}

export interface ItemAnalysis {
  item: EntityRef
  definition: Pick<ItemDefinition, 'boundary' | 'functions' | 'operational_environment'>
  assets: (EntityRef & { properties: CiaProperty[] })[]
  damageScenarios: (EntityRef & {
    /** Asset properties whose loss leads to the damage scenario. */
    causes: { assetId: string; property: CiaProperty }[]
    threatScenarioIds: string[]
    impactRatings: Pick<ImpactRating, 'id' | 'impact_category' | 'rating_value'>[]
  })[]
  threatScenarios: AnalysedThreat[]
  attackPaths: (EntityRef & { rated: boolean })[]
}
