import { createAssetApi } from './assets'
import type { ApiClient } from './client'
import { isExampleProject } from './mocks/data/headlamp'
import type { Asset, ItemAsset } from './models/asset'
import { readAllPages, type PageRequest } from './pagination'
import type { AssetService } from './services/assets'
import type { ItemApi, ItemContentService, ItemService } from './services/items'
import { unwrap } from './unwrap'
import { ifMatch } from './versions'

// REAL: item definitions on `/api/v1/projects/{project_id}/item-definitions` and their assets (`./assets.ts`).
// Risks and scenarios have no frontend adapter yet, so real items have nothing else below them. The example
// project is served completely by the mock item API until it lives in the backend.

const collection = '/api/v1/projects/{project_id}/item-definitions'
const member = '/api/v1/projects/{project_id}/item-definitions/{item_id}'

const inProject = (projectId: string) => ({ params: { path: { project_id: projectId } } })
const inItem = (projectId: string, itemId: string) => ({ params: { path: { project_id: projectId, item_id: itemId } } })
const none = async () => []

/** Asset row of the item views. Scenarios are not connected yet, so real assets have no counts or risk. */
function toItemAsset({ id, code, name, properties }: Asset): ItemAsset {
  return { id, code, name, component: '', properties: properties.map((p) => p.property), damageScenarios: 0, threatScenarios: 0, maxRisk: null }
}

export function createItemApi(client: ApiClient, example: ItemApi): ItemApi {
  const items: ItemService = {
    list: async (projectId, page) => {
      if (isExampleProject(projectId)) return example.items.list(projectId, page)
      const readPage = async (query: PageRequest) => (await unwrap(client.GET(collection, {
        params: { ...inProject(projectId).params, query },
      }))) ?? []
      return page ? readPage(page) : readAllPages(readPage)
    },
    get: (projectId, itemId) => {
      if (isExampleProject(projectId)) return example.items.get(projectId, itemId)
      return unwrap(client.GET(member, inItem(projectId, itemId)))
    },
    create: (projectId, body) => {
      if (isExampleProject(projectId)) return example.items.create(projectId, body)
      return unwrap(client.POST(collection, { ...inProject(projectId), body: { ...body, name: body.name.trim() } }))
    },
    update: (projectId, itemId, body, version) => {
      if (isExampleProject(projectId)) return example.items.update(projectId, itemId, body)
      const name = body.name?.trim()
      return unwrap(client.PATCH(member, {
        ...inItem(projectId, itemId),
        headers: ifMatch(version),
        body: name === undefined ? body : { ...body, name },
      }))
    },
    delete: async (projectId, itemId, version) => {
      if (isExampleProject(projectId)) return example.items.delete(projectId, itemId)
      await unwrap(client.DELETE(member, { ...inItem(projectId, itemId), headers: ifMatch(version) }))
    },
  }

  const realAssets = createAssetApi(client, items.list)

  const content: ItemContentService = {
    children: async (projectId, itemId) => {
      if (isExampleProject(projectId)) return example.content.children(projectId, itemId)
      return (await realAssets.names(projectId, itemId)).map(({ id, code, name }) => ({ type: 'assets' as const, id, code, name }))
    },
    // Assets are always linked to their item; real projects have no scenarios that could be unassigned yet.
    unassigned: (projectId, itemId) => (isExampleProject(projectId) ? example.content.unassigned(projectId, itemId) : none()),
    assets: async (projectId, itemId) => {
      if (isExampleProject(projectId)) return example.content.assets(projectId, itemId)
      return (await realAssets.list(projectId, itemId)).map(toItemAsset)
    },
    addAsset: async (projectId, itemId, asset) => {
      if (isExampleProject(projectId)) return example.content.addAsset(projectId, itemId, asset)
      return toItemAsset(await realAssets.create(projectId, itemId, asset))
    },
    risks: (projectId, itemId) => (isExampleProject(projectId) ? example.content.risks(projectId, itemId) : none()),
    threatScenarios: (projectId, itemId) =>
      isExampleProject(projectId) ? example.content.threatScenarios(projectId, itemId) : none(),
    damageScenarios: (projectId, itemId) =>
      isExampleProject(projectId) ? example.content.damageScenarios(projectId, itemId) : none(),
    attackPaths: (projectId, itemId) => (isExampleProject(projectId) ? example.content.attackPaths(projectId, itemId) : none()),
  }

  const assetsOf = (projectId: string) => (isExampleProject(projectId) ? example.assets : realAssets.service)
  const assets: AssetService = {
    get: (projectId, assetId) => assetsOf(projectId).get(projectId, assetId),
    update: (projectId, assetId, body, seen) => assetsOf(projectId).update(projectId, assetId, body, seen),
    relations: (projectId, assetId) => assetsOf(projectId).relations(projectId, assetId),
    delete: (projectId, assetId, version) => assetsOf(projectId).delete(projectId, assetId, version),
  }

  // Scenarios and attack paths only exist in the example project, so their mocks serve every request.
  return {
    items,
    content,
    assets,
    damageScenarios: example.damageScenarios,
    threatScenarios: example.threatScenarios,
    attackPaths: example.attackPaths,
  }
}
