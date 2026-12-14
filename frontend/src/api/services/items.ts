import type { ItemAnalysis } from '../models/analysis'
import type { ItemAsset, NewAsset } from '../models/asset'
import type { ItemDefinition, ItemDefinitionBody, PatchItemDefinitionBody } from '../models/item'
import type { RiskGroup } from '../models/risk'
import type { EntityRef, TreeNode } from '../models/tree'
import type { PageRequest } from '../pagination'
import type { AssetService } from './assets'
import type { DamageScenarioService } from './damageScenarios'
import type { AttackPathService } from './attackPaths'
import type { ThreatScenarioService } from './threatScenarios'

// Services of the item views. `../items.ts` implements them on the openapi-fetch client (item definitions only),
// `../mocks/mockItemApi.ts` in memory (tests and the example project).

/**
 * CRUD of item definitions, 1:1 with `/projects/{project_id}/item-definitions` (#83). Calls reject
 * with an `ApiError`, e.g. status 404 for unknown items and 422 for invalid bodies.
 */
export interface ItemService {
  /** Returns one page when specified, or all item definitions for the workspace tree. */
  list(projectId: string, page?: PageRequest): Promise<ItemDefinition[]>
  get(projectId: string, itemId: string): Promise<ItemDefinition>
  create(projectId: string, body: ItemDefinitionBody): Promise<ItemDefinition>
  update(projectId: string, itemId: string, body: PatchItemDefinitionBody, version?: number): Promise<ItemDefinition>
  delete(projectId: string, itemId: string, version?: number): Promise<void>
}

/** What the item views show below an item, until the asset and risk endpoints exist. */
export interface ItemContentService {
  /** Elements below the item for the sidebar tree (assets, damage scenarios, ...). */
  children(projectId: string, itemId: string): Promise<TreeNode[]>
  /**
   * Elements of the item without a link upwards (damage scenarios without an asset, threat scenarios
   * without a damage scenario, attack paths without a threat scenario), with the elements below them.
   */
  unassigned(projectId: string, itemId: string): Promise<TreeNode[]>
  assets(projectId: string, itemId: string): Promise<ItemAsset[]>
  addAsset(projectId: string, itemId: string, asset: NewAsset): Promise<ItemAsset>
  risks(projectId: string, itemId: string): Promise<RiskGroup[]>
  /** All threat scenarios of the item, also those without links. */
  threatScenarios(projectId: string, itemId: string): Promise<EntityRef[]>
  damageScenarios(projectId: string, itemId: string): Promise<EntityRef[]>
  attackPaths(projectId: string, itemId: string): Promise<EntityRef[]>
  /** Everything below the item with ratings, risks and treatment decisions, for the views of the whole project. */
  analysis(projectId: string, itemId: string): Promise<ItemAnalysis>
}

export interface ItemApi {
  items: ItemService
  content: ItemContentService
  assets: AssetService
  damageScenarios: DamageScenarioService
  threatScenarios: ThreatScenarioService
  attackPaths: AttackPathService
}
