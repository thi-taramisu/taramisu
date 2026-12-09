import type { AssetApi } from './assets'
import type { ApiClient } from './client'
import { ApiError } from './errors'
import type { ItemDefinition } from './models/item'
import type { ThreatScenario, ThreatScenarioRelations, ThreatScenarioRisks, ThreatTarget } from './models/threatScenario'
import type { EntityRef } from './models/tree'
import { createOwnerLookup } from './owners'
import { readAllPages } from './pagination'
import type { components } from './schema'
import type { ThreatScenarioService } from './services/threatScenarios'
import { unwrap } from './unwrap'
import { requireVersion } from './versions'

// REAL: threat scenarios on `/api/v1/item-definitions/{item_definition_id}/threat-scenarios`. Their links to damage
// scenarios and attack paths need the adapters of those types (#350, #397), so real threat scenarios have none yet.

type BackendThreatScenario = components['schemas']['ThreatScenarioBody']

const collection = '/api/v1/item-definitions/{item_definition_id}/threat-scenarios'
const member = '/api/v1/item-definitions/{item_definition_id}/threat-scenarios/{id}'
const risks = '/api/v1/threat-scenarios/{threat_scenario_id}/risks'
const attackPaths = '/api/v1/item-definitions/{item_definition_id}/attack-paths'
const targetLinks = '/api/v1/item-definitions/{item_definition_id}/threat-scenario-asset-properties'
const targetLink = '/api/v1/item-definitions/{item_definition_id}/threat-scenario-asset-properties/{id}'

const inItem = (itemId: string) => ({ params: { path: { item_definition_id: itemId } } })
const inThreat = (itemId: string, id: string) => ({ params: { path: { item_definition_id: itemId, id } } })

function toThreatScenario(entry: BackendThreatScenario): ThreatScenario {
  return {
    id: entry.id,
    version: entry.version,
    item_definition_id: entry.item_definition_id,
    code: entry.display_id,
    title: entry.title,
    cause_of_compromise: entry.cause_of_compromise ?? null,
    elicitation_method: entry.elicitation_method ?? null,
    technical_notes: entry.technical_notes ?? null,
  }
}

const same = (a: ThreatTarget, b: ThreatTarget) => a.assetId === b.assetId && a.property === b.property

async function notConnected(): Promise<never> {
  throw new ApiError(501, 'Damage scenarios and attack paths cannot be linked to threat scenarios of this project yet.')
}

/** The threat scenario routes of the backend, used by the item API for projects from the backend. */
export interface ThreatScenarioApi {
  service: ThreatScenarioService
  /** The threat scenarios of an item, e.g. for the tree. */
  list(projectId: string, itemId: string): Promise<EntityRef[]>
}

/**
 * @param listItems the items of a project. The routes need the item, which the threat scenario page URL does not have,
 *   so a threat scenario that was not listed before is looked up in the items of its project.
 * @param assets the assets of an item with the IDs of their properties, which the targets link to
 */
export function createThreatScenarioApi(
  client: ApiClient,
  listItems: (projectId: string) => Promise<ItemDefinition[]>,
  assets: Pick<AssetApi, 'list'>,
): ThreatScenarioApi {
  const owners = createOwnerLookup(listItems, (projectId, itemId) => rawList(projectId, itemId), 'Threat scenario not found.')

  async function rawList(projectId: string, itemId: string) {
    const list = await readAllPages(async (query) => (await unwrap(client.GET(collection, { params: { ...inItem(itemId).params, query } }))) ?? [])
    for (const entry of list) owners.remember(projectId, entry.id, itemId)
    return list
  }

  /** The asset property links of the threat scenario, each with the target it stands for. */
  async function targetsOf(projectId: string, itemId: string, id: string) {
    const links = (await readAllPages(async (query) =>
      (await unwrap(client.GET(targetLinks, { params: { ...inItem(itemId).params, query } }))) ?? []))
      .filter((link) => link.threat_scenario_id === id)
    // Most threat scenarios have no target, so the assets are only read when one needs a name.
    const properties = links.length === 0 ? [] : (await assets.list(projectId, itemId))
      .flatMap((asset) => asset.properties.map((p) => ({ id: p.id, target: { assetId: asset.id, property: p.property } })))
    return links.flatMap((link) => {
      const found = properties.find((p) => p.id === link.asset_cybersecurity_property_id)
      return found ? [{ link, target: found.target }] : []
    })
  }

  async function relations(projectId: string, id: string): Promise<ThreatScenarioRelations> {
    const itemId = await owners.itemOf(projectId, id)
    return { damageScenarios: [], attackPaths: [], targets: (await targetsOf(projectId, itemId, id)).map(({ target }) => target) }
  }

  /** Replaces the targets link by link: removes those no longer wanted with their version, then adds the new ones. */
  async function setTargets(projectId: string, id: string, wanted: ThreatTarget[]) {
    const itemId = await owners.itemOf(projectId, id)
    const current = await targetsOf(projectId, itemId, id)
    for (const { link, target } of current) {
      if (wanted.some((next) => same(next, target))) continue
      await unwrap(client.DELETE(targetLink, { params: { path: { item_definition_id: itemId, id: link.id } }, headers: requireVersion(link.version) }))
    }
    const added = wanted.filter((next) => !current.some(({ target }) => same(next, target)))
    if (added.length > 0) {
      const declared = await assets.list(projectId, itemId)
      for (const next of added) {
        const propertyId = declared.find((asset) => asset.id === next.assetId)?.properties.find((p) => p.property === next.property)?.id
        if (!propertyId) throw new ApiError(422, 'The asset does not have this cybersecurity property.')
        await unwrap(client.POST(targetLinks, { ...inItem(itemId), body: { threat_scenario_id: id, asset_cybersecurity_property_id: propertyId } }))
      }
    }
    return relations(projectId, id)
  }

  /**
   * The risks as the backend calculates them (#413). The damage scenarios with their impact ratings follow with the
   * damage scenario adapter (#350); the attack paths are named from the item's attack paths, until the attack path
   * adapter (#397) can name them.
   */
  async function riskOf(projectId: string, id: string): Promise<ThreatScenarioRisks> {
    // The route is not scoped to the item, so the lookup also makes sure the threat scenario is one of the project.
    const itemId = await owners.itemOf(projectId, id)
    const result = await unwrap(client.GET(risks, { params: { path: { threat_scenario_id: id } } }))
    const paths = result.attack_paths.length === 0 ? [] : await readAllPages(async (query) =>
      (await unwrap(client.GET(attackPaths, { params: { ...inItem(itemId).params, query } }))) ?? [])
    return {
      damageScenarios: [],
      attackPaths: result.attack_paths.map((path) => {
        const named = paths.find((entry) => entry.id === path.id)
        return {
          id: path.id,
          code: named?.display_id ?? '',
          name: named?.title ?? '',
          feasibility: path.feasibility_rating,
          isPartial: path.is_partial_early_stage,
        }
      }),
      feasibility: result.feasibility ? { rating: result.feasibility.rating, attackPathId: result.feasibility.attack_path_id } : null,
      riskValues: result.risk_values,
    }
  }

  const service: ThreatScenarioService = {
    create: async (projectId, { item_definition_id: itemId, title, damage_scenario_ids }) => {
      if (damage_scenario_ids.length > 0) return notConnected()
      const created = await unwrap(client.POST(collection, { ...inItem(itemId), body: { title: title.trim() } }))
      owners.remember(projectId, created.id, itemId)
      return toThreatScenario(created)
    },
    get: async (projectId, id) => {
      const itemId = await owners.itemOf(projectId, id)
      return toThreatScenario(await unwrap(client.GET(member, inThreat(itemId, id))))
    },
    update: async (projectId, id, body, version) => {
      const itemId = await owners.itemOf(projectId, id)
      const patch = body.title === undefined ? body : { ...body, title: body.title.trim() }
      return toThreatScenario(await unwrap(client.PATCH(member, { ...inThreat(itemId, id), headers: requireVersion(version), body: patch })))
    },
    delete: async (projectId, id, version) => {
      const itemId = await owners.itemOf(projectId, id)
      await unwrap(client.DELETE(member, { ...inThreat(itemId, id), headers: requireVersion(version) }))
      owners.forget(projectId, id)
    },
    relations,
    linkDamageScenario: notConnected,
    unlinkDamageScenario: notConnected,
    linkAttackPath: notConnected,
    unlinkAttackPath: notConnected,
    risks: riskOf,
    setTargets,
  }

  return {
    service,
    list: async (projectId, itemId) =>
      (await rawList(projectId, itemId)).map((entry) => ({ id: entry.id, code: entry.display_id, name: entry.title })),
  }
}
