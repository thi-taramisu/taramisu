import type { ApiClient } from './client'
import { ApiError } from './errors'
import type { Asset, AssetProperty, CiaProperty, NewAsset } from './models/asset'
import type { ItemDefinition } from './models/item'
import type { components } from './schema'
import type { AssetService } from './services/assets'
import { readAllPages } from './pagination'
import { unwrap } from './unwrap'
import { ifMatch } from './versions'

// REAL: assets on `/api/v1/item-definitions/{item_definition_id}/assets` with their cybersecurity properties
// as a sub-resource. Relations need the damage and threat scenarios, which are not connected yet, so real
// assets have none. The display ID (`code`, e.g. AS-1) is the backend's `display_id`.

type BackendAsset = components['schemas']['Asset']
type BackendProperty = components['schemas']['AssetCybersecurityProperty']
type PropertyType = BackendProperty['property_type']

const assets = '/api/v1/item-definitions/{item_definition_id}/assets'
const asset = '/api/v1/item-definitions/{item_definition_id}/assets/{id}'
const properties = '/api/v1/item-definitions/{item_definition_id}/assets/{asset_id}/cybersecurity-properties'
const property = '/api/v1/item-definitions/{item_definition_id}/assets/{asset_id}/cybersecurity-properties/{id}'

const CIA_ORDER: CiaProperty[] = ['C', 'I', 'A']
const TO_CIA: Record<PropertyType, CiaProperty> = { CONFIDENTIALITY: 'C', INTEGRITY: 'I', AVAILABILITY: 'A' }
const FROM_CIA: Record<CiaProperty, PropertyType> = { C: 'CONFIDENTIALITY', I: 'INTEGRITY', A: 'AVAILABILITY' }

const key = (projectId: string, assetId: string) => `${projectId}/${assetId}`
const inItem = (itemId: string) => ({ params: { path: { item_definition_id: itemId } } })
const inAsset = (itemId: string, assetId: string) => ({ params: { path: { item_definition_id: itemId, id: assetId } } })
const ofAsset = (itemId: string, assetId: string) => ({ params: { path: { item_definition_id: itemId, asset_id: assetId } } })
const inProperty = (itemId: string, assetId: string, id: string) => ({
  params: { path: { item_definition_id: itemId, asset_id: assetId, id } },
})

/** The asset routes of the backend, used by the item API for projects from the backend. */
export interface AssetApi {
  service: AssetService
  /** The assets of an item without their properties, e.g. for the tree. */
  names(projectId: string, itemId: string): Promise<Pick<Asset, 'id' | 'code' | 'name'>[]>
  /** The assets of an item with their properties. */
  list(projectId: string, itemId: string): Promise<Asset[]>
  /** Creates the asset and then its properties, so a failed property leaves the asset without it. */
  create(projectId: string, itemId: string, asset: NewAsset): Promise<Asset>
}

/**
 * @param listItems the items of a project. Asset routes need the item, which the asset page URL does not have,
 *   so an asset that was not listed before is looked up in the items of its project.
 */
export function createAssetApi(client: ApiClient, listItems: (projectId: string) => Promise<ItemDefinition[]>): AssetApi {
  // Item of each listed asset, per project, so an asset is only found in the project it was listed in.
  const itemOf = new Map<string, string>()

  async function rawAssets(projectId: string, itemId: string) {
    const list = await readAllPages(async (query) => (await unwrap(client.GET(assets, { params: { ...inItem(itemId).params, query } }))) ?? [])
    for (const entry of list) itemOf.set(key(projectId, entry.id), itemId)
    return list
  }

  function rawProperties(itemId: string, assetId: string) {
    return readAllPages(async (query) => (await unwrap(client.GET(properties, { params: { ...ofAsset(itemId, assetId).params, query } }))) ?? [])
  }

  async function toAsset(itemId: string, entry: BackendAsset): Promise<Asset> {
    const declared = await rawProperties(itemId, entry.id)
    const byProperty = new Map(declared.map((p) => [TO_CIA[p.property_type], p]))
    return {
      id: entry.id,
      version: entry.version,
      item_definition_id: itemId,
      code: entry.display_id,
      name: entry.name,
      description: entry.description ?? null,
      identification_source: entry.identification_source ?? null,
      properties: CIA_ORDER.flatMap((p): AssetProperty[] => {
        const declaredProperty = byProperty.get(p)
        if (!declaredProperty) return []
        const { id, version, description } = declaredProperty
        return [{ property: p, description: description ?? null, id, version }]
      }),
    }
  }

  async function findItem(projectId: string, assetId: string) {
    for (const item of await listItems(projectId)) {
      await rawAssets(projectId, item.id)
      const found = itemOf.get(key(projectId, assetId))
      if (found) return found
    }
    throw new ApiError(404, 'Asset not found.')
  }

  // Lookups in progress, so the queries of one asset page (asset, relations) share one walk through the items.
  const lookups = new Map<string, Promise<string>>()

  async function itemIdOf(projectId: string, assetId: string) {
    const known = itemOf.get(key(projectId, assetId))
    if (known) return known
    const running = lookups.get(key(projectId, assetId))
    if (running) return running
    const lookup = findItem(projectId, assetId).finally(() => lookups.delete(key(projectId, assetId)))
    lookups.set(key(projectId, assetId), lookup)
    return lookup
  }

  async function get(projectId: string, assetId: string) {
    const itemId = await itemIdOf(projectId, assetId)
    return toAsset(itemId, await unwrap(client.GET(asset, inAsset(itemId, assetId))))
  }

  const service: AssetService = {
    get,
    update: async (projectId, assetId, { properties: wanted, ...fields }, seen) => {
      const itemId = await itemIdOf(projectId, assetId)
      // The versions of what the form showed, so a change by someone else since then is rejected with 412.
      const base = seen ?? await get(projectId, assetId)
      if (Object.keys(fields).length > 0) {
        const body = fields.name === undefined ? fields : { ...fields, name: fields.name.trim() }
        await unwrap(client.PATCH(asset, { ...inAsset(itemId, assetId), headers: ifMatch(base.version), body }))
      }
      if (wanted) {
        // The backend keeps each property as its own record: remove, change and add them one by one.
        for (const existing of base.properties) {
          if (!existing.id) continue
          const next = wanted.find((p) => p.property === existing.property)
          const params = { ...inProperty(itemId, assetId, existing.id), headers: ifMatch(existing.version) }
          if (!next) {
            await unwrap(client.DELETE(property, params))
          } else if (existing.description !== next.description) {
            await unwrap(client.PATCH(property, { ...params, body: { description: next.description } }))
          }
        }
        for (const next of wanted) {
          if (base.properties.some((p) => p.property === next.property)) continue
          const body = { property_type: FROM_CIA[next.property], description: next.description }
          await unwrap(client.POST(properties, { ...ofAsset(itemId, assetId), body }))
        }
      }
      return get(projectId, assetId)
    },
    relations: async (projectId, assetId) => {
      await itemIdOf(projectId, assetId)
      return { damageScenarios: [], threatScenarios: [] }
    },
    delete: async (projectId, assetId, version) => {
      const itemId = await itemIdOf(projectId, assetId)
      await unwrap(client.DELETE(asset, { ...inAsset(itemId, assetId), headers: ifMatch(version) }))
      itemOf.delete(key(projectId, assetId))
    },
  }

  return {
    service,
    names: async (projectId, itemId) =>
      (await rawAssets(projectId, itemId)).map((entry) => ({ id: entry.id, code: entry.display_id, name: entry.name })),
    list: async (projectId, itemId) =>
      Promise.all((await rawAssets(projectId, itemId)).map((entry) => toAsset(itemId, entry))),
    create: async (projectId, itemId, { name, properties: declared }) => {
      const created = await unwrap(client.POST(assets, { ...inItem(itemId), body: { name: name.trim() } }))
      itemOf.set(key(projectId, created.id), itemId)
      for (const p of CIA_ORDER.filter((cia) => declared.includes(cia))) {
        await unwrap(client.POST(properties, { ...ofAsset(itemId, created.id), body: { property_type: FROM_CIA[p] } }))
      }
      return toAsset(itemId, created)
    },
  }
}
