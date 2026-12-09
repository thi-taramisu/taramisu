import type { ApiClient } from './client'
import { readAllPages } from './pagination'
import { unwrap } from './unwrap'

// REAL: the links of threat scenarios to damage scenarios (`threat-damage-links`) and to attack paths
// (`threat-attack-path-links`). Both are item-scoped and have no version, so they are deleted without `If-Match`.
// The adapters of all three types use these, so a link reads the same from either side.

const damageLinks = '/api/v1/item-definitions/{item_definition_id}/threat-damage-links'
const damageLink = '/api/v1/item-definitions/{item_definition_id}/threat-damage-links/{id}'
const pathLinks = '/api/v1/item-definitions/{item_definition_id}/threat-attack-path-links'
const pathLink = '/api/v1/item-definitions/{item_definition_id}/threat-attack-path-links/{id}'

const inItem = (itemId: string) => ({ params: { path: { item_definition_id: itemId } } })
const inLink = (itemId: string, id: string) => ({ params: { path: { item_definition_id: itemId, id } } })

/** A link of a threat scenario to an element of the same item, with the ID of that element as `otherId`. */
export interface ThreatLink {
  id: string
  threatScenarioId: string
  otherId: string
}

/** The links of one kind within an item. */
export interface ThreatLinkRoute {
  list(itemId: string): Promise<ThreatLink[]>
  /** Links the threat scenario to the other element. */
  add(itemId: string, threatScenarioId: string, otherId: string): Promise<void>
  /** Removes every link between the two; none is no error, so a repeated call after a partial failure passes. */
  remove(itemId: string, threatScenarioId: string, otherId: string): Promise<void>
}

export interface ThreatLinks {
  damageScenarios: ThreatLinkRoute
  attackPaths: ThreatLinkRoute
}

export function createThreatLinks(client: ApiClient): ThreatLinks {
  const damageScenarios: ThreatLinkRoute = {
    list: async (itemId) =>
      (await readAllPages(async (query) => (await unwrap(client.GET(damageLinks, { params: { ...inItem(itemId).params, query } }))) ?? []))
        .map((link) => ({ id: link.id, threatScenarioId: link.threat_scenario_id, otherId: link.damage_scenario_id })),
    add: async (itemId, threatScenarioId, otherId) => {
      await unwrap(client.POST(damageLinks, { ...inItem(itemId), body: { threat_scenario_id: threatScenarioId, damage_scenario_id: otherId } }))
    },
    remove: async (itemId, threatScenarioId, otherId) => {
      for (const link of await damageScenarios.list(itemId)) {
        if (link.threatScenarioId === threatScenarioId && link.otherId === otherId) await unwrap(client.DELETE(damageLink, inLink(itemId, link.id)))
      }
    },
  }

  const attackPaths: ThreatLinkRoute = {
    list: async (itemId) =>
      (await readAllPages(async (query) => (await unwrap(client.GET(pathLinks, { params: { ...inItem(itemId).params, query } }))) ?? []))
        .map((link) => ({ id: link.id, threatScenarioId: link.threat_scenario_id, otherId: link.attack_path_id })),
    add: async (itemId, threatScenarioId, otherId) => {
      await unwrap(client.POST(pathLinks, { ...inItem(itemId), body: { threat_scenario_id: threatScenarioId, attack_path_id: otherId } }))
    },
    remove: async (itemId, threatScenarioId, otherId) => {
      for (const link of await attackPaths.list(itemId)) {
        if (link.threatScenarioId === threatScenarioId && link.otherId === otherId) await unwrap(client.DELETE(pathLink, inLink(itemId, link.id)))
      }
    },
  }

  return { damageScenarios, attackPaths }
}
