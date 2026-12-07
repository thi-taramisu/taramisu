import type { ApiClient } from './client'
import { ApiError } from './errors'
import { isExampleProject } from './mocks/data/headlamp'
import { readAllPages, type PageRequest } from './pagination'
import type { ItemApi, ItemContentService, ItemService } from './services/items'
import { unwrap } from './unwrap'
import { createAttackPathApi } from './attackPaths'
import { ifMatch } from './versions'

// REAL: item definitions and attack paths with feasibility ratings. Other content stays unavailable
// until its adapters are integrated. The example project is served completely by the mock item API.

const collection = '/api/v1/projects/{project_id}/item-definitions'
const member = '/api/v1/projects/{project_id}/item-definitions/{item_id}'

const inProject = (projectId: string) => ({ params: { path: { project_id: projectId } } })
const inItem = (projectId: string, itemId: string) => ({ params: { path: { project_id: projectId, item_id: itemId } } })
const none = async () => []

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

  const attackPaths = createAttackPathApi(client, items, example.attackPaths)

  const content: ItemContentService = {
    children: async (projectId, itemId) => isExampleProject(projectId) ? example.content.children(projectId, itemId) : (await attackPaths.list(projectId, itemId)).map((path) => ({ type: 'attack-paths', id: path.id, code: path.code, name: path.title })),
    unassigned: (projectId, itemId) => (isExampleProject(projectId) ? example.content.unassigned(projectId, itemId) : none()),
    assets: (projectId, itemId) => (isExampleProject(projectId) ? example.content.assets(projectId, itemId) : none()),
    addAsset: async (projectId, itemId, asset) => {
      if (isExampleProject(projectId)) return example.content.addAsset(projectId, itemId, asset)
      throw new ApiError(501, 'Assets cannot be added to this project yet.')
    },
    risks: (projectId, itemId) => (isExampleProject(projectId) ? example.content.risks(projectId, itemId) : none()),
    threatScenarios: (projectId, itemId) =>
      isExampleProject(projectId) ? example.content.threatScenarios(projectId, itemId) : none(),
    damageScenarios: (projectId, itemId) =>
      isExampleProject(projectId) ? example.content.damageScenarios(projectId, itemId) : none(),
    attackPaths: async (projectId, itemId) => isExampleProject(projectId) ? example.content.attackPaths(projectId, itemId) : (await attackPaths.list(projectId, itemId)).map((path) => ({ id: path.id, code: path.code, name: path.title })),
  }

  // Assets and scenarios remain mocked until their separate API integrations arrive.
  return {
    items,
    content,
    assets: example.assets,
    damageScenarios: example.damageScenarios,
    threatScenarios: example.threatScenarios,
    attackPaths,
  }
}
