import { QueryClient } from '@tanstack/react-query'
import type { ApiClient } from './client'
import { ApiError } from './errors'
import { isExampleProject } from './mocks/data/headlamp'
import { readAllPages, type PageRequest } from './pagination'
import type { ItemApi, ItemContentService, ItemService } from './services/items'
import { createDamageScenarioApi } from './damageScenarios'
import { unwrap } from './unwrap'
import { ifMatch } from './versions'

// REAL: item definitions and damage scenarios use their backend routes. The Headlamp example
// is served entirely by the mock API. Other entity adapters are added in their own tickets.

const collection = '/api/v1/projects/{project_id}/item-definitions'
const member = '/api/v1/projects/{project_id}/item-definitions/{item_id}'

const inProject = (projectId: string) => ({ params: { path: { project_id: projectId } } })
const inItem = (projectId: string, itemId: string) => ({ params: { path: { project_id: projectId, item_id: itemId } } })
const none = async () => []

export function createItemApi(client: ApiClient, example: ItemApi, queryClient = new QueryClient()): ItemApi {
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

  const damage = createDamageScenarioApi(client, items, example.damageScenarios, queryClient)

  const content: ItemContentService = {
    children: (projectId, itemId) => isExampleProject(projectId)
      ? example.content.children(projectId, itemId) : damage.tree(projectId, itemId).then((tree) => tree.children),
    unassigned: (projectId, itemId) => isExampleProject(projectId)
      ? example.content.unassigned(projectId, itemId) : damage.tree(projectId, itemId).then((tree) => tree.unassigned),
    assets: (projectId, itemId) => (isExampleProject(projectId) ? example.content.assets(projectId, itemId) : damage.assets(projectId, itemId)),
    addAsset: async (projectId, itemId, asset) => {
      if (isExampleProject(projectId)) return example.content.addAsset(projectId, itemId, asset)
      throw new ApiError(501, 'Assets cannot be added to this project yet.')
    },
    risks: (projectId, itemId) => (isExampleProject(projectId) ? example.content.risks(projectId, itemId) : none()),
    threatScenarios: (projectId, itemId) =>
      isExampleProject(projectId) ? example.content.threatScenarios(projectId, itemId) : none(),
    damageScenarios: (projectId, itemId) =>
      isExampleProject(projectId) ? example.content.damageScenarios(projectId, itemId) : damage.list(projectId, itemId).then((rows) => rows.map((row) => ({ id: row.id, name: row.title, code: row.code }))),
    attackPaths: (projectId, itemId) => (isExampleProject(projectId) ? example.content.attackPaths(projectId, itemId) : none()),
  }

  // Other entity services remain mocked until their separate adapters are integrated.
  return {
    items,
    content,
    assets: example.assets,
    damageScenarios: damage.service,
    threatScenarios: example.threatScenarios,
    attackPaths: example.attackPaths,
  }
}
