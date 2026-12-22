import type { Asset, AssetRelations, PatchAssetBody } from '../models/asset'

/**
 * Assets with their cybersecurity properties and relations. `../assets.ts` implements them on the backend's
 * asset and property routes, `../mocks/mockAssets.ts` in memory; calls reject with an `ApiError` like the item
 * service. Links to damage scenarios are changed through the damage scenario service.
 */
export interface AssetService {
  get(projectId: string, assetId: string): Promise<Asset>
  /**
   * Rejects with 409 if a removed property still leads to a damage scenario, and with 412 if the asset or one of its
   * properties changed since `seen` was loaded. Without `seen`, the current asset is the base.
   *
   * The fields and each property are saved one by one. `onSaved` gets the stored asset after each of them, which is
   * the `seen` to try again with if a later one fails.
   */
  update(projectId: string, assetId: string, body: PatchAssetBody, seen?: Asset, onSaved?: (saved: Asset) => void): Promise<Asset>
  relations(projectId: string, assetId: string): Promise<AssetRelations>
  /** Deletes the asset with its properties and their links to damage and threat scenarios. */
  delete(projectId: string, assetId: string, version?: number): Promise<void>
}
