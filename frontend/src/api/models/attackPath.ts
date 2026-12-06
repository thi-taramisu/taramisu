import type { components } from '../schema'
import type { EntityRef } from './tree'

type Schemas = components['schemas']

// Views normalize omitted API fields to null. The example project has no backend record versions.

export type AnalysisApproach = NonNullable<Schemas['AttackPathBody']['analysis_approach']>

/** One entry of the JSON column `attack_steps_and_weaknesses`, whose shape the data model leaves open. */
export interface AttackStep {
  description: string
}

export interface AttackPath extends Pick<Schemas['AttackPathBody'], 'id' | 'item_definition_id' | 'title' | 'is_partial_early_stage'> {
  version?: number
  /** Backend display_id, e.g. AP-1. */
  code: string
  analysis_approach: AnalysisApproach | null
  /** Null while the column has no value yet, or while its format is unsupported. */
  attack_steps_and_weaknesses: AttackStep[] | null
  /** The backend holds steps in a format the view cannot edit; they must not be sent on save. */
  unsupported_steps?: true
}

/** POST body: title, owning item and the threat scenarios the attack path realizes; the other fields follow on its page. */
export type AttackPathBody = Pick<AttackPath, 'item_definition_id' | 'title'> & {
  threat_scenario_ids: string[]
}

/** PATCH body: only the given fields change. */
export type PatchAttackPathBody = Partial<Pick<AttackPath, 'title' | 'analysis_approach' | 'is_partial_early_stage' | 'attack_steps_and_weaknesses'>>

export type AttackFeasibility = NonNullable<Schemas['AttackFeasibilityRatingBody']['feasibility_rating']>

/** Attack-potential-based rating of an attack path; at most one per attack path [RQ-15-10]. */
export interface AttackFeasibilityRating {
  version?: number
  rating_method?: Schemas['AttackFeasibilityRatingBody']['rating_method']
  id: string
  attack_path_id: string
  ap_elapsed_time: number | null
  ap_specialist_expertise: number | null
  ap_knowledge_of_item: number | null
  ap_window_of_opportunity: number | null
  ap_equipment: number | null
  /** Sum of the five factors; null until all of them are rated. */
  ap_total_score: number | null
  feasibility_rating: AttackFeasibility | null
  rationale: string | null
}

/** PUT body: replaces the stored rating. */
export type AttackFeasibilityRatingBody = Omit<AttackFeasibilityRating, 'id' | 'attack_path_id' | 'version'>

export interface AttackPathRelations {
  threatScenarios: EntityRef[]
}
