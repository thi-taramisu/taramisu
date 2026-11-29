import type { Asset, AssetRelations, PatchAssetBody } from '../models/asset'

/**
 * Assets with their cybersecurity properties and relations. `../assets.ts` implements them on the backend's
 * asset and property routes, `../mocks/mockAssets.ts` in memory; calls reject with an `ApiError` like the item
 * service. Links to damage scenarios are changed through the damage scenario service.
 */
export interface AssetService {
  get(projectId: string, assetId: string): Promise<Asset>
  /** Rejects with 409 if a removed property still leads to a damage scenario. */
  update(projectId: string, assetId: string, body: PatchAssetBody): Promise<Asset>
  relations(projectId: string, assetId: string): Promise<AssetRelations>
  /** Deletes the asset with its properties and their links to damage and threat scenarios. */
  delete(projectId: string, assetId: string): Promise<void>
}
