import type {
  AttackFeasibilityRating,
  AttackFeasibilityRatingBody,
  AttackPath,
  AttackPathBody,
  AttackPathRelations,
  PatchAttackPathBody,
} from '../models/attackPath'

/**
 * Attack paths with their rating and links. Real adapters and the example project share this contract; calls
 * reject with an `ApiError` like the item service.
 */
export interface AttackPathService {
  list(projectId: string, itemId: string): Promise<AttackPath[]>
  delete(projectId: string, attackPathId: string, version?: number): Promise<void>
  deleteRating(projectId: string, attackPathId: string, version?: number): Promise<void>
  /** Rejects with 422 if a threat scenario is not one of the item or is given twice. */
  create(projectId: string, body: AttackPathBody): Promise<AttackPath>
  get(projectId: string, attackPathId: string): Promise<AttackPath>
  update(projectId: string, attackPathId: string, body: PatchAttackPathBody, version?: number): Promise<AttackPath>
  /** Null while the attack path is not rated. */
  rating(projectId: string, attackPathId: string): Promise<AttackFeasibilityRating | null>
  updateRating(projectId: string, attackPathId: string, body: AttackFeasibilityRatingBody, version?: number): Promise<AttackFeasibilityRating>
  relations(projectId: string, attackPathId: string): Promise<AttackPathRelations>
  linkThreatScenario(projectId: string, attackPathId: string, threatScenarioId: string): Promise<AttackPathRelations>
  unlinkThreatScenario(projectId: string, attackPathId: string, threatScenarioId: string): Promise<AttackPathRelations>
}
