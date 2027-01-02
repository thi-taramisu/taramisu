import type { CiaProperty } from '../models/asset'
import type {
  DamageScenario,
  DamageScenarioBody,
  DamageScenarioRelations,
  ImpactRating,
  ImpactRatingBody,
  PatchDamageScenarioBody,
} from '../models/damageScenario'

/**
 * Damage scenarios with their impact ratings. The real adapter and the isolated Headlamp mock
 * reject with an `ApiError` carrying the HTTP status.
 */
export interface DamageScenarioService {
  /** Rejects with a `CreatedWithoutLinksError` if the scenario exists, but its links could not be saved. */
  create(projectId: string, body: DamageScenarioBody): Promise<DamageScenario>
  get(projectId: string, damageScenarioId: string, itemId?: string): Promise<DamageScenario>
  update(projectId: string, damageScenarioId: string, body: PatchDamageScenarioBody, itemId?: string): Promise<DamageScenario>
  delete(projectId: string, damageScenarioId: string, expectedVersion?: number, itemId?: string): Promise<void>
  /** Stored ratings only; a category without a row is not rated. */
  impactRatings(projectId: string, damageScenarioId: string, itemId?: string): Promise<ImpactRating[]>
  updateImpactRatings(projectId: string, damageScenarioId: string, body: ImpactRatingBody[], itemId?: string): Promise<ImpactRating[]>
  relations(projectId: string, damageScenarioId: string, itemId?: string): Promise<DamageScenarioRelations>
  /** Creates the link to the asset or replaces its properties; needs at least one property [RQ-15-02]. */
  linkAsset(projectId: string, damageScenarioId: string, assetId: string, properties: CiaProperty[], itemId?: string): Promise<DamageScenarioRelations>
  /** Links the given properties of the asset too and keeps its other links, e.g. those that someone else added. */
  addAssetLinks(projectId: string, damageScenarioId: string, assetId: string, properties: CiaProperty[], itemId?: string): Promise<DamageScenarioRelations>
  unlinkAsset(projectId: string, damageScenarioId: string, assetId: string, itemId?: string): Promise<DamageScenarioRelations>
  linkThreatScenario(projectId: string, damageScenarioId: string, threatScenarioId: string, itemId?: string): Promise<DamageScenarioRelations>
  unlinkThreatScenario(projectId: string, damageScenarioId: string, threatScenarioId: string, itemId?: string): Promise<DamageScenarioRelations>
}
