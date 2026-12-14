import { QueryClient } from '@tanstack/react-query'
import { createAssetApi } from './assets'
import type { ApiClient } from './client'
import { ApiError } from './errors'
import type { Asset, AssetRelations, ItemAsset } from './models/asset'
import { readAllPages, type PageRequest } from './pagination'
import type { ItemApi, ItemContentService, ItemService } from './services/items'
import { createDamageScenarioApi } from './damageScenarios'
import { buildItemTree } from './itemTree'
import { createItemAnalysis } from './itemAnalysis'
import { createThreatLinks } from './threatLinks'
import { createTreeCache } from './treeCache'
import { createThreatScenarioApi } from './threatScenarios'
import { unwrap } from './unwrap'
import { createAttackPathApi } from './attackPaths'
import { ifMatch } from './versions'

// REAL: item definitions on `/api/v1/projects/{project_id}/item-definitions`, their assets (`./assets.ts`), damage
// scenarios (`./damageScenarios.ts`), threat scenarios (`./threatScenarios.ts`) and attack paths (`./attackPaths.ts`).

const collection = '/api/v1/projects/{project_id}/item-definitions'
const member = '/api/v1/projects/{project_id}/item-definitions/{item_id}'

const inProject = (projectId: string) => ({ params: { path: { project_id: projectId } } })
const inItem = (projectId: string, itemId: string) => ({ params: { path: { project_id: projectId, item_id: itemId } } })

/**
 * Asset row of the item views with the number of scenarios it leads to. The highest risk needs the risks of every
 * linked threat scenario, which the asset's Risks tab loads, so the table leaves it empty for real assets.
 */
function toItemAsset({ id, code, name, properties }: Asset, relations?: AssetRelations): ItemAsset {
  return {
    id,
    code,
    name,
    component: '',
    properties: properties.map((p) => p.property),
    damageScenarios: relations?.damageScenarios.length ?? 0,
    threatScenarios: relations?.threatScenarios.length ?? 0,
    maxRisk: null,
  }
}

export function createItemApi(client: ApiClient, queryClient = new QueryClient()): ItemApi {
  const items: ItemService = {
    list: async (projectId, page) => {
      const readPage = async (query: PageRequest) => (await unwrap(client.GET(collection, {
        params: { ...inProject(projectId).params, query },
      }))) ?? []
      return page ? readPage(page) : readAllPages(readPage)
    },
    get: (projectId, itemId) => {
      return unwrap(client.GET(member, inItem(projectId, itemId)))
    },
    create: (projectId, body) => {
      return unwrap(client.POST(collection, { ...inProject(projectId), body: { ...body, name: body.name.trim() } }))
    },
    update: (projectId, itemId, body, version) => {
      const name = body.name?.trim()
      return unwrap(client.PATCH(member, {
        ...inItem(projectId, itemId),
        headers: ifMatch(version),
        body: name === undefined ? body : { ...body, name },
      }))
    },
    delete: async (projectId, itemId, version) => {
      await unwrap(client.DELETE(member, { ...inItem(projectId, itemId), headers: ifMatch(version) }))
    },
  }

  // The adapters name the elements they link to with each other's lists, so they refer to each other lazily.
  const threatNames = { list: (projectId: string, itemId: string) => realThreats.list(projectId, itemId) }
  const links = createThreatLinks(client)
  const damage = createDamageScenarioApi(client, items, {
    ...threatNames,
    pruneTargets: (itemId) => realThreats.pruneTargets(itemId),
  }, queryClient)
  const realAssets = createAssetApi(client, items.list, async (projectId, itemId, assetId) => {
    const relations = (await realThreats.assetRelations(projectId, itemId)).get(assetId)
    if (!relations) throw new ApiError(404, 'Asset not found.')
    return relations
  })
  const attackPaths = createAttackPathApi(client, items, threatNames)
  const realThreats = createThreatScenarioApi(client, items.list, {
    assets: realAssets,
    links,
    damageScenarios: { list: damage.list, impactRatings: (projectId, id, itemId) => damage.service.impactRatings(projectId, id, itemId) },
    attackPaths,
  })

  /** The tree of an item, shared by its linked and unassigned elements, so opening it reads each route once per item. */
  const loadShared = createTreeCache(client, queryClient)
  const itemTree = (projectId: string, itemId: string) => loadShared(projectId, itemId, async () => {
    const [assetNames, damageScenarios, threats, paths, damageLinks, pathLinks] = await Promise.all([
      realAssets.names(projectId, itemId),
      damage.listWithAssets(projectId, itemId),
      realThreats.list(projectId, itemId),
      attackPaths.list(projectId, itemId),
      links.damageScenarios.list(itemId),
      links.attackPaths.list(itemId),
    ])
    return buildItemTree({
      assets: assetNames,
      damageScenarios,
      threatScenarios: threats,
      attackPaths: paths.map(({ id, code, title }) => ({ id, code, name: title })),
      damageLinks,
      pathLinks,
    })
  })

  const analysis = createItemAnalysis(client, {
    getItem: items.get,
    assets: realAssets,
    damageScenarios: { list: damage.list, impactRatings: (projectId, id, itemId) => damage.service.impactRatings(projectId, id, itemId) },
    threatScenarios: realThreats,
    attackPaths,
    links,
  })

  const content: ItemContentService = {
    analysis,
    children: async (projectId, itemId) => {
      return (await itemTree(projectId, itemId)).children
    },
    unassigned: async (projectId, itemId) => {
      return (await itemTree(projectId, itemId)).unassigned
    },
    assets: async (projectId, itemId) => {
      const assets = await realAssets.list(projectId, itemId)
      const relations = await realThreats.assetRelations(projectId, itemId, assets)
      return assets.map((asset) => toItemAsset(asset, relations.get(asset.id)))
    },
    addAsset: async (projectId, itemId, asset) => {
      return toItemAsset(await realAssets.create(projectId, itemId, asset))
    },
    threatScenarios: (projectId, itemId) =>
      realThreats.list(projectId, itemId),
    damageScenarios: (projectId, itemId) =>
      damage.list(projectId, itemId).then((rows) => rows.map((row) => ({ id: row.id, name: row.title, code: row.code }))),
    attackPaths: async (projectId, itemId) => {
      return (await attackPaths.list(projectId, itemId)).map(({ id, code, title }) => ({ id, code, name: title }))
    },
  }

  return {
    items,
    content,
    assets: realAssets.service,
    damageScenarios: damage.service,
    threatScenarios: realThreats.service,
    attackPaths,
  }
}
