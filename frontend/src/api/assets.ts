import type { ApiClient } from './client'
import type { Asset, AssetProperty, AssetRelations, CiaProperty, NewAsset } from './models/asset'
import type { ItemDefinition } from './models/item'
import type { components } from './schema'
import type { AssetService } from './services/assets'
import { ApiError } from './errors'
import { createOwnerLookup } from './owners'
import { readAllPages } from './pagination'
import { unwrap } from './unwrap'
import { ifMatch } from './versions'

// REAL: assets on `/api/v1/item-definitions/{item_definition_id}/assets` with their cybersecurity properties
// as a sub-resource. Their relations come from the links of the damage and threat scenarios, which the item API
// passes in. The display ID (`code`, e.g. AS-1) is the backend's `display_id`.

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
 * @param relationsOf the damage and threat scenarios an asset of the item leads to
 */
export function createAssetApi(
  client: ApiClient,
  listItems: (projectId: string) => Promise<ItemDefinition[]>,
  relationsOf: (projectId: string, itemId: string, assetId: string) => Promise<AssetRelations>,
): AssetApi {
  const owners = createOwnerLookup(listItems, (projectId, itemId) => rawAssets(projectId, itemId), 'Asset not found.')
  const itemIdOf = owners.itemOf

  async function rawAssets(projectId: string, itemId: string) {
    const list = await readAllPages(async (query) => (await unwrap(client.GET(assets, { params: { ...inItem(itemId).params, query } }))) ?? [])
    for (const entry of list) owners.remember(projectId, entry.id, itemId)
    return list
  }

  function rawProperties(itemId: string, assetId: string) {
    return readAllPages(async (query) => (await unwrap(client.GET(properties, { params: { ...ofAsset(itemId, assetId).params, query } }))) ?? [])
  }

  /** Takes a property that is declared like this already as done: it can be saved although its answer was lost. */
  async function declareProperty(itemId: string, assetId: string, { property: cia, description }: AssetProperty) {
    try {
      return await unwrap(client.POST(properties, { ...ofAsset(itemId, assetId), body: { property_type: FROM_CIA[cia], description } }))
    } catch (error) {
      if (!(error instanceof ApiError) || error.status !== 409) throw error
      const stored = (await rawProperties(itemId, assetId)).find((p) => p.property_type === FROM_CIA[cia])
      if (!stored || (stored.description ?? null) !== description) throw error
      return stored
    }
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

  async function get(projectId: string, assetId: string) {
    const itemId = await itemIdOf(projectId, assetId)
    return toAsset(itemId, await unwrap(client.GET(asset, inAsset(itemId, assetId))))
  }

  const service: AssetService = {
    get,
    update: async (projectId, assetId, { properties: wanted, ...fields }, seen, onSaved) => {
      const itemId = await itemIdOf(projectId, assetId)
      // The versions of what the form showed, so a change by someone else since then is rejected with 412.
      const base = seen ?? await get(projectId, assetId)
      let saved = base
      function store(change: Partial<Asset>) {
        saved = { ...saved, ...change }
        onSaved?.(saved)
      }
      const others = (cia: CiaProperty) => saved.properties.filter((p) => p.property !== cia)
      if (Object.keys(fields).length > 0) {
        const body = fields.name === undefined ? fields : { ...fields, name: fields.name.trim() }
        const updated = await unwrap(client.PATCH(asset, { ...inAsset(itemId, assetId), headers: ifMatch(base.version), body }))
        store({
          version: updated.version,
          name: updated.name,
          description: updated.description ?? null,
          identification_source: updated.identification_source ?? null,
        })
      }
      if (wanted) {
        // The backend keeps each property as its own record: remove, change and add them one by one.
        for (const existing of base.properties) {
          if (!existing.id) continue
          const next = wanted.find((p) => p.property === existing.property)
          const params = { ...inProperty(itemId, assetId, existing.id), headers: ifMatch(existing.version) }
          if (!next) {
            await unwrap(client.DELETE(property, params))
            store({ properties: others(existing.property) })
          } else if (existing.description !== next.description) {
            const { version } = await unwrap(client.PATCH(property, { ...params, body: { description: next.description } }))
            store({ properties: [...others(existing.property), { ...existing, description: next.description, version }] })
          }
        }
        for (const next of wanted) {
          if (base.properties.some((p) => p.property === next.property)) continue
          const { id, version } = await declareProperty(itemId, assetId, next)
          store({ properties: [...others(next.property), { ...next, id, version }] })
        }
      }
      // Everything is saved by now, so failing to read it back does not fail the save.
      return get(projectId, assetId).catch(() => ({
        ...saved,
        properties: CIA_ORDER.flatMap((cia) => saved.properties.filter((p) => p.property === cia)),
      }))
    },
    relations: async (projectId, assetId) => {
      return relationsOf(projectId, await itemIdOf(projectId, assetId), assetId)
    },
    delete: async (projectId, assetId, version) => {
      const itemId = await itemIdOf(projectId, assetId)
      await unwrap(client.DELETE(asset, { ...inAsset(itemId, assetId), headers: ifMatch(version) }))
      owners.forget(projectId, assetId)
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
      owners.remember(projectId, created.id, itemId)
      for (const p of CIA_ORDER.filter((cia) => declared.includes(cia))) {
        await unwrap(client.POST(properties, { ...ofAsset(itemId, created.id), body: { property_type: FROM_CIA[p] } }))
      }
      return toAsset(itemId, created)
    },
  }
}
