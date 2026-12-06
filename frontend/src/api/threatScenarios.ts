import type { ApiClient } from './client'
import { ApiError } from './errors'
import type { ItemDefinition } from './models/item'
import type { ThreatScenario, ThreatScenarioRelations, ThreatScenarioRisks } from './models/threatScenario'
import type { EntityRef } from './models/tree'
import { createOwnerLookup } from './owners'
import { readAllPages } from './pagination'
import type { components } from './schema'
import type { ThreatScenarioService } from './services/threatScenarios'
import { unwrap } from './unwrap'
import { ifMatch } from './versions'

// REAL: threat scenarios on `/api/v1/item-definitions/{item_definition_id}/threat-scenarios`. Their links to damage
// scenarios and attack paths need the adapters of those types (#350, #397), so real threat scenarios have none yet.

type BackendThreatScenario = components['schemas']['ThreatScenarioBody']

const collection = '/api/v1/item-definitions/{item_definition_id}/threat-scenarios'
const member = '/api/v1/item-definitions/{item_definition_id}/threat-scenarios/{id}'
const risks = '/api/v1/threat-scenarios/{threat_scenario_id}/risks'
const attackPaths = '/api/v1/item-definitions/{item_definition_id}/attack-paths'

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
 */
export function createThreatScenarioApi(client: ApiClient, listItems: (projectId: string) => Promise<ItemDefinition[]>): ThreatScenarioApi {
  const owners = createOwnerLookup(listItems, (projectId, itemId) => rawList(projectId, itemId), 'Threat scenario not found.')

  async function rawList(projectId: string, itemId: string) {
    const list = await readAllPages(async (query) => (await unwrap(client.GET(collection, { params: { ...inItem(itemId).params, query } }))) ?? [])
    for (const entry of list) owners.remember(projectId, entry.id, itemId)
    return list
  }

  async function relations(projectId: string, id: string): Promise<ThreatScenarioRelations> {
    await owners.itemOf(projectId, id)
    return { damageScenarios: [], attackPaths: [], targets: [] }
  }

  /**
   * The risks as the backend calculates them (#413). The damage scenarios with their impact ratings follow with the
   * damage scenario adapter (#350); the attack paths are named from the item's attack paths.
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
      return toThreatScenario(await unwrap(client.PATCH(member, { ...inThreat(itemId, id), headers: ifMatch(version), body: patch })))
    },
    delete: async (projectId, id, version) => {
      const itemId = await owners.itemOf(projectId, id)
      await unwrap(client.DELETE(member, { ...inThreat(itemId, id), headers: ifMatch(version) }))
      owners.forget(projectId, id)
    },
    relations,
    linkDamageScenario: notConnected,
    unlinkDamageScenario: notConnected,
    linkAttackPath: notConnected,
    unlinkAttackPath: notConnected,
    risks: riskOf,
    setTargets: notConnected,
  }

  return {
    service,
    list: async (projectId, itemId) =>
      (await rawList(projectId, itemId)).map((entry) => ({ id: entry.id, code: entry.display_id, name: entry.title })),
  }
}
