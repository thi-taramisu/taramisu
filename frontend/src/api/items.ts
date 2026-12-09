import { QueryClient } from '@tanstack/react-query'
import { createAssetApi } from './assets'
import type { ApiClient } from './client'
import { isExampleProject } from './mocks/data/headlamp'
import { ApiError } from './errors'
import type { Asset, AssetRelations, ItemAsset } from './models/asset'
import { readAllPages, type PageRequest } from './pagination'
import type { AssetService } from './services/assets'
import type { ItemApi, ItemContentService, ItemService } from './services/items'
import { createDamageScenarioApi } from './damageScenarios'
import type { ThreatScenarioService } from './services/threatScenarios'
import { createThreatLinks } from './threatLinks'
import { createThreatScenarioApi } from './threatScenarios'
import { unwrap } from './unwrap'
import { createAttackPathApi } from './attackPaths'
import { ifMatch } from './versions'

// REAL: item definitions on `/api/v1/projects/{project_id}/item-definitions`, their assets (`./assets.ts`), damage
// scenarios (`./damageScenarios.ts`), threat scenarios (`./threatScenarios.ts`) and attack paths (`./attackPaths.ts`).
// Item risks remain unavailable. The example project is served completely by the mock item API until it lives in the backend.

const collection = '/api/v1/projects/{project_id}/item-definitions'
const member = '/api/v1/projects/{project_id}/item-definitions/{item_id}'

const inProject = (projectId: string) => ({ params: { path: { project_id: projectId } } })
const inItem = (projectId: string, itemId: string) => ({ params: { path: { project_id: projectId, item_id: itemId } } })
const none = async () => []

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

  // The adapters name the elements they link to with each other's lists, so they refer to each other lazily.
  const threatNames = { list: (projectId: string, itemId: string) => realThreats.list(projectId, itemId) }
  const links = createThreatLinks(client)
  const damage = createDamageScenarioApi(client, items, example.damageScenarios, {
    ...threatNames,
    pruneTargets: (itemId) => realThreats.pruneTargets(itemId),
  }, queryClient)
  const realAssets = createAssetApi(client, items.list, async (projectId, itemId, assetId) => {
    const relations = (await realThreats.assetRelations(projectId, itemId)).get(assetId)
    if (!relations) throw new ApiError(404, 'Asset not found.')
    return relations
  })
  const attackPaths = createAttackPathApi(client, items, example.attackPaths, threatNames)
  const realThreats = createThreatScenarioApi(client, items.list, {
    assets: realAssets,
    links,
    damageScenarios: { list: damage.list, impactRatings: (projectId, id, itemId) => damage.service.impactRatings(projectId, id, itemId) },
    attackPaths,
  })

  /**
   * The threat scenarios and attack paths of an item, split as in the example project: those with a link upwards (to a
   * damage scenario, to a threat scenario) are listed below the item, the others under "Unassigned". Shared by both
   * parts of the tree like `damage.tree`, so opening the tree reads each route once per item.
   */
  const linkedTree = (projectId: string, itemId: string) => queryClient.fetchQuery({
    queryKey: ['projects', projectId, 'items', itemId, 'linked-tree'],
    queryFn: () => loadLinkedTree(projectId, itemId),
    staleTime: 30_000,
  })
  async function loadLinkedTree(projectId: string, itemId: string) {
    const [threats, paths, damageLinks, pathLinks] = await Promise.all([
      realThreats.list(projectId, itemId),
      attackPaths.list(projectId, itemId),
      links.damageScenarios.list(itemId),
      links.attackPaths.list(itemId),
    ])
    const threatNodes = threats.map((threat) => ({ type: 'threat-scenarios' as const, ...threat }))
    const pathNodes = paths.map(({ id, code, title }) => ({ type: 'attack-paths' as const, id, code, name: title }))
    const hasDamage = (id: string) => damageLinks.some((link) => link.threatScenarioId === id)
    const hasThreat = (id: string) => pathLinks.some((link) => link.otherId === id)
    return {
      children: [...threatNodes.filter((node) => hasDamage(node.id)), ...pathNodes.filter((node) => hasThreat(node.id))],
      unassigned: [...threatNodes.filter((node) => !hasDamage(node.id)), ...pathNodes.filter((node) => !hasThreat(node.id))],
    }
  }

  const content: ItemContentService = {
    children: async (projectId, itemId) => {
      if (isExampleProject(projectId)) return example.content.children(projectId, itemId)
      const [assets, scenarios, linked] = await Promise.all([
        realAssets.names(projectId, itemId),
        damage.tree(projectId, itemId),
        linkedTree(projectId, itemId),
      ])
      return [...assets.map(({ id, code, name }) => ({ type: 'assets' as const, id, code, name })), ...scenarios.children, ...linked.children]
    },
    // Damage scenarios without asset property links, threat scenarios without damage scenarios and attack paths
    // without threat scenarios appear under Unassigned.
    unassigned: async (projectId, itemId) => {
      if (isExampleProject(projectId)) return example.content.unassigned(projectId, itemId)
      const [scenarios, linked] = await Promise.all([damage.tree(projectId, itemId), linkedTree(projectId, itemId)])
      return [...scenarios.unassigned, ...linked.unassigned]
    },
    assets: async (projectId, itemId) => {
      if (isExampleProject(projectId)) return example.content.assets(projectId, itemId)
      const assets = await realAssets.list(projectId, itemId)
      const relations = await realThreats.assetRelations(projectId, itemId, assets)
      return assets.map((asset) => toItemAsset(asset, relations.get(asset.id)))
    },
    addAsset: async (projectId, itemId, asset) => {
      if (isExampleProject(projectId)) return example.content.addAsset(projectId, itemId, asset)
      return toItemAsset(await realAssets.create(projectId, itemId, asset))
    },
    risks: (projectId, itemId) => (isExampleProject(projectId) ? example.content.risks(projectId, itemId) : none()),
    threatScenarios: (projectId, itemId) =>
      isExampleProject(projectId) ? example.content.threatScenarios(projectId, itemId) : realThreats.list(projectId, itemId),
    damageScenarios: (projectId, itemId) =>
      isExampleProject(projectId) ? example.content.damageScenarios(projectId, itemId) : damage.list(projectId, itemId).then((rows) => rows.map((row) => ({ id: row.id, name: row.title, code: row.code }))),
    attackPaths: async (projectId, itemId) => {
      if (isExampleProject(projectId)) return example.content.attackPaths(projectId, itemId)
      return (await attackPaths.list(projectId, itemId)).map(({ id, code, title }) => ({ id, code, name: title }))
    },
  }

  const assetsOf = (projectId: string) => (isExampleProject(projectId) ? example.assets : realAssets.service)
  const assets: AssetService = {
    get: (projectId, assetId) => assetsOf(projectId).get(projectId, assetId),
    update: (projectId, assetId, body, seen) => assetsOf(projectId).update(projectId, assetId, body, seen),
    relations: (projectId, assetId) => assetsOf(projectId).relations(projectId, assetId),
    delete: (projectId, assetId, version) => assetsOf(projectId).delete(projectId, assetId, version),
  }

  const threatsOf = (projectId: string) => (isExampleProject(projectId) ? example.threatScenarios : realThreats.service)
  const threatScenarios: ThreatScenarioService = {
    create: (projectId, body) => threatsOf(projectId).create(projectId, body),
    get: (projectId, id) => threatsOf(projectId).get(projectId, id),
    update: (projectId, id, body, version) => threatsOf(projectId).update(projectId, id, body, version),
    delete: (projectId, id, version) => threatsOf(projectId).delete(projectId, id, version),
    relations: (projectId, id) => threatsOf(projectId).relations(projectId, id),
    linkDamageScenario: (projectId, id, damageId) => threatsOf(projectId).linkDamageScenario(projectId, id, damageId),
    unlinkDamageScenario: (projectId, id, damageId) => threatsOf(projectId).unlinkDamageScenario(projectId, id, damageId),
    linkAttackPath: (projectId, id, pathId) => threatsOf(projectId).linkAttackPath(projectId, id, pathId),
    unlinkAttackPath: (projectId, id, pathId) => threatsOf(projectId).unlinkAttackPath(projectId, id, pathId),
    risks: (projectId, id) => threatsOf(projectId).risks(projectId, id),
    setTargets: (projectId, id, targets) => threatsOf(projectId).setTargets(projectId, id, targets),
  }

  return {
    items,
    content,
    assets,
    damageScenarios: damage.service,
    threatScenarios,
    attackPaths,
  }
}
