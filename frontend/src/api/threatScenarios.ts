import type { AssetApi } from './assets'
import type { ApiClient } from './client'
import { ApiError } from './errors'
import type { Asset, AssetRelations, CiaProperty } from './models/asset'
import type { ItemDefinition } from './models/item'
import type { ImpactRating } from './models/damageScenario'
import type { ThreatCause, ThreatScenario, ThreatScenarioRelations, ThreatScenarioRisks, ThreatTarget } from './models/threatScenario'
import type { EntityRef } from './models/tree'
import { createOwnerLookup } from './owners'
import { readAllPages } from './pagination'
import type { components } from './schema'
import type { ThreatScenarioService } from './services/threatScenarios'
import type { ThreatLinks } from './threatLinks'
import { createTreatmentDecisionApi } from './treatmentDecisions'
import { unwrap } from './unwrap'
import { requireVersion } from './versions'

// REAL: threat scenarios on `/api/v1/item-definitions/{item_definition_id}/threat-scenarios`, their targets as
// `threat-scenario-asset-properties`, their links (`./threatLinks.ts`) and the risks the backend calculates.

type BackendThreatScenario = components['schemas']['ThreatScenarioBody']

const collection = '/api/v1/item-definitions/{item_definition_id}/threat-scenarios'
const member = '/api/v1/item-definitions/{item_definition_id}/threat-scenarios/{id}'
const risks = '/api/v1/threat-scenarios/{threat_scenario_id}/risks'
const causeLinks = '/api/v1/item-definitions/{item_definition_id}/damage-scenario-asset-properties'
const targetLinks = '/api/v1/item-definitions/{item_definition_id}/threat-scenario-asset-properties'
const targetLink = '/api/v1/item-definitions/{item_definition_id}/threat-scenario-asset-properties/{id}'

const CIA_ORDER: CiaProperty[] = ['C', 'I', 'A']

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

/** What the threat scenarios need of the other types of an item; `./items.ts` passes their adapters. */
export interface ThreatScenarioDependencies {
  /** The assets of an item with the IDs of their properties, which targets and causes link to. */
  assets: Pick<AssetApi, 'list'>
  links: ThreatLinks
  damageScenarios: {
    list(projectId: string, itemId: string): Promise<{ id: string; code: string; title: string }[]>
    impactRatings(projectId: string, damageScenarioId: string, itemId: string): Promise<ImpactRating[]>
  }
  attackPaths: {
    list(projectId: string, itemId: string): Promise<{ id: string; code: string; title: string }[]>
  }
}

/** The threat scenario routes of the backend, used by the item API for projects from the backend. */
export interface ThreatScenarioApi {
  service: ThreatScenarioService
  /** The threat scenarios of an item, e.g. for the tree. */
  list(projectId: string, itemId: string): Promise<EntityRef[]>
  /**
   * Removes the targets of the item's threat scenarios that no longer lead to a linked damage scenario, as the mock
   * does (`syncLinks`). The backend does not check this rule, so every change that can take a cause away calls it.
   * Best effort: it runs after that change succeeded and never rejects, so a failure cannot report the change as
   * failed. A target it misses is not shown and is removed with the next save of the targets.
   */
  pruneTargets(itemId: string): Promise<void>
  /**
   * For each asset of the item, the damage scenarios it leads to and the threat scenarios linked to them, as in the
   * example project.
   */
  assetRelations(projectId: string, itemId: string, declared?: Asset[]): Promise<Map<string, AssetRelations>>
}

/**
 * @param listItems the items of a project. The routes need the item, which the threat scenario page URL does not have,
 *   so a threat scenario that was not listed before is looked up in the items of its project.
 */
export function createThreatScenarioApi(
  client: ApiClient,
  listItems: (projectId: string) => Promise<ItemDefinition[]>,
  { assets, links, damageScenarios, attackPaths }: ThreatScenarioDependencies,
): ThreatScenarioApi {
  const owners = createOwnerLookup(listItems, (projectId, itemId) => rawList(projectId, itemId), 'Threat scenario not found.')

  async function rawList(projectId: string, itemId: string) {
    const list = await readAllPages(async (query) => (await unwrap(client.GET(collection, { params: { ...inItem(itemId).params, query } }))) ?? [])
    for (const entry of list) owners.remember(projectId, entry.id, itemId)
    return list
  }

  const readTargetLinks = (itemId: string) =>
    readAllPages(async (query) => (await unwrap(client.GET(targetLinks, { params: { ...inItem(itemId).params, query } }))) ?? [])
  const readCauseLinks = (itemId: string) =>
    readAllPages(async (query) => (await unwrap(client.GET(causeLinks, { params: { ...inItem(itemId).params, query } }))) ?? [])

  /** The IDs of the asset properties whose loss leads to a damage scenario linked to the threat scenario. */
  async function causeIds(itemId: string, id: string) {
    const linked = new Set((await links.damageScenarios.list(itemId)).filter((link) => link.threatScenarioId === id).map((link) => link.otherId))
    if (linked.size === 0) return new Set<string>()
    return new Set((await readCauseLinks(itemId)).filter((link) => linked.has(link.damage_scenario_id)).map((link) => link.asset_cybersecurity_property_id))
  }

  async function pruneTargets(itemId: string) {
    try {
      await removeStaleTargets(itemId)
    } catch { /* See `ThreatScenarioApi.pruneTargets`: the change that called it has succeeded already. */ }
  }

  async function removeStaleTargets(itemId: string) {
    const [targets, damageLinks, causes] = await Promise.all([readTargetLinks(itemId), links.damageScenarios.list(itemId), readCauseLinks(itemId)])
    for (const target of targets) {
      const leads = damageLinks.some((link) => link.threatScenarioId === target.threat_scenario_id &&
        causes.some((cause) => cause.damage_scenario_id === link.otherId && cause.asset_cybersecurity_property_id === target.asset_cybersecurity_property_id))
      if (!leads) await unwrap(client.DELETE(targetLink, { ...inThreat(itemId, target.id), headers: requireVersion(target.version) }))
    }
  }

  async function relations(projectId: string, id: string): Promise<ThreatScenarioRelations> {
    const itemId = await owners.itemOf(projectId, id)
    const [damageLinks, pathLinks, targets] = await Promise.all([
      links.damageScenarios.list(itemId),
      links.attackPaths.list(itemId),
      readTargetLinks(itemId),
    ])
    const damageIds = damageLinks.filter((link) => link.threatScenarioId === id).map((link) => link.otherId)
    const pathIds = pathLinks.filter((link) => link.threatScenarioId === id).map((link) => link.otherId)
    // Most threat scenarios have few links, so the other types are only read when one needs a name. Without a linked
    // damage scenario no target leads anywhere, so there is none to show.
    const [scenarios, causes, paths, declared] = await Promise.all([
      damageIds.length ? damageScenarios.list(projectId, itemId) : [],
      damageIds.length ? readCauseLinks(itemId) : [],
      pathIds.length ? attackPaths.list(projectId, itemId) : [],
      damageIds.length ? assets.list(projectId, itemId) : [],
    ])
    const causeIdsOf = new Set(causes.filter((link) => damageIds.includes(link.damage_scenario_id)).map((link) => link.asset_cybersecurity_property_id))
    // Only targets that lead to a linked damage scenario count, as in the mock; others are left over from a missed cleanup.
    const ownTargets = targets.filter((link) => link.threat_scenario_id === id && causeIdsOf.has(link.asset_cybersecurity_property_id))
    const properties = declared.flatMap((asset) => asset.properties.map((p) => ({ id: p.id, asset, property: p.property })))
    const causeOf = (propertyId: string): ThreatCause[] => properties
      .filter((p) => p.id === propertyId)
      .map(({ asset, property }) => ({ asset: { id: asset.id, code: asset.code, name: asset.name }, property }))
    return {
      damageScenarios: scenarios.filter((ds) => damageIds.includes(ds.id)).map((ds) => ({
        id: ds.id,
        code: ds.code,
        name: ds.title,
        causes: causes.filter((link) => link.damage_scenario_id === ds.id).flatMap((link) => causeOf(link.asset_cybersecurity_property_id)),
      })),
      attackPaths: paths.filter((path) => pathIds.includes(path.id)).map((path) => ({ id: path.id, code: path.code, name: path.title })),
      targets: ownTargets.flatMap((link) => causeOf(link.asset_cybersecurity_property_id).map(({ asset, property }) => ({ assetId: asset.id, property }))),
    }
  }

  /**
   * Replaces the targets link by link: removes those no longer wanted with their version, then adds the new ones.
   * The versions are read here, not when the form was opened, so two users editing the targets at the same time get no 412.
   */
  async function setTargets(projectId: string, id: string, wanted: ThreatTarget[]) {
    const itemId = await owners.itemOf(projectId, id)
    // Same rule as the UNIQUE constraint of `threat_scenario_asset_property`.
    if (new Set(wanted.map(({ assetId, property }) => `${assetId}:${property}`)).size !== wanted.length) {
      throw new ApiError(422, 'Each asset property can only be targeted once.')
    }
    const [declared, causes, targets] = await Promise.all([assets.list(projectId, itemId), causeIds(itemId, id), readTargetLinks(itemId)])
    const propertyOf = ({ assetId, property }: ThreatTarget) => declared.find((asset) => asset.id === assetId)?.properties.find((p) => p.property === property)?.id
    // Check every target before changing any, so a rejected change leaves the targets as they were.
    const added: string[] = []
    for (const next of wanted) {
      const propertyId = propertyOf(next)
      if (!propertyId) throw new ApiError(422, 'The asset does not have this cybersecurity property.')
      if (!causes.has(propertyId)) throw new ApiError(422, `Property ${next.property} of asset ${next.assetId} does not lead to a linked damage scenario.`)
      added.push(propertyId)
    }
    const current = targets.filter((link) => link.threat_scenario_id === id)
    for (const link of current) {
      if (added.includes(link.asset_cybersecurity_property_id)) continue
      await unwrap(client.DELETE(targetLink, { ...inThreat(itemId, link.id), headers: requireVersion(link.version) }))
    }
    for (const propertyId of added) {
      if (current.some((link) => link.asset_cybersecurity_property_id === propertyId)) continue
      await unwrap(client.POST(targetLinks, { ...inItem(itemId), body: { threat_scenario_id: id, asset_cybersecurity_property_id: propertyId } }))
    }
    return relations(projectId, id)
  }

  /** The risks as the backend calculates them (#413), with the impact ratings and attack paths they come from. */
  async function riskOf(projectId: string, id: string): Promise<ThreatScenarioRisks> {
    // The route is not scoped to the item, so the lookup also makes sure the threat scenario is one of the project.
    const itemId = await owners.itemOf(projectId, id)
    const [result, linked] = await Promise.all([
      unwrap(client.GET(risks, { params: { path: { threat_scenario_id: id } } })),
      relations(projectId, id),
    ])
    const ratings = await Promise.all(linked.damageScenarios.map((ds) => damageScenarios.impactRatings(projectId, ds.id, itemId)))
    return {
      damageScenarios: linked.damageScenarios.map(({ id: dsId, code, name, causes }, index) => ({
        id: dsId,
        code,
        name,
        targetedCauses: causes.filter((cause) => linked.targets.some((target) => target.assetId === cause.asset.id && target.property === cause.property)),
        impactRatings: ratings[index].map(({ id: ratingId, impact_category, rating_value }) => ({ id: ratingId, impact_category, rating_value })),
      })),
      attackPaths: result.attack_paths.map((path) => {
        const named = linked.attackPaths.find((entry) => entry.id === path.id)
        return { id: path.id, code: named?.code ?? '', name: named?.name ?? '', feasibility: path.feasibility_rating, isPartial: path.is_partial_early_stage }
      }),
      feasibility: result.feasibility ? { rating: result.feasibility.rating, attackPathId: result.feasibility.attack_path_id } : null,
      riskValues: result.risk_values,
    }
  }

  /**
   * The relations of every asset of the item, read with one request per route.
   * @param known the assets of the item, if the caller has already read them
   */
  async function assetRelations(projectId: string, itemId: string, known?: Asset[]): Promise<Map<string, AssetRelations>> {
    const [declared, causes] = await Promise.all([known ?? assets.list(projectId, itemId), readCauseLinks(itemId)])
    const none = () => new Map(declared.map((asset) => [asset.id, { damageScenarios: [], threatScenarios: [] }]))
    if (causes.length === 0) return none()
    const [scenarios, threats, damageLinks, targets] = await Promise.all([
      damageScenarios.list(projectId, itemId),
      rawList(projectId, itemId),
      links.damageScenarios.list(itemId),
      readTargetLinks(itemId),
    ])
    return new Map(declared.map((asset) => {
      const propertyOf = (propertyId: string) => asset.properties.find((p) => p.id === propertyId)?.property
      const linkedScenarios = scenarios.flatMap((ds) => {
        const linked = new Set(causes.filter((link) => link.damage_scenario_id === ds.id).map((link) => propertyOf(link.asset_cybersecurity_property_id)))
        return linked.size && [...linked].some(Boolean)
          ? [{ id: ds.id, code: ds.code, name: ds.title, linkedProperties: CIA_ORDER.filter((p) => linked.has(p)) }]
          : []
      })
      const damageIds = linkedScenarios.map((ds) => ds.id)
      const threatScenarios = threats.flatMap((threat) => {
        const damageScenarioIds = damageLinks
          .filter((link) => link.threatScenarioId === threat.id && damageIds.includes(link.otherId))
          .map((link) => link.otherId)
        if (damageScenarioIds.length === 0) return []
        // As in `relations`: only targets that lead to a damage scenario linked to the threat scenario count.
        const leads = (propertyId: string) => causes.some((cause) => cause.asset_cybersecurity_property_id === propertyId &&
          damageLinks.some((link) => link.threatScenarioId === threat.id && link.otherId === cause.damage_scenario_id))
        const targeted = new Set(targets
          .filter((link) => link.threat_scenario_id === threat.id && leads(link.asset_cybersecurity_property_id))
          .map((link) => propertyOf(link.asset_cybersecurity_property_id)))
        return [{ id: threat.id, code: threat.display_id, name: threat.title, targetedProperties: CIA_ORDER.filter((p) => targeted.has(p)), damageScenarioIds }]
      })
      return [asset.id, { damageScenarios: linkedScenarios, threatScenarios }]
    }))
  }

  const decisions = createTreatmentDecisionApi(client)

  const service: ThreatScenarioService = {
    create: async (projectId, { item_definition_id: itemId, title, damage_scenario_ids }) => {
      if (new Set(damage_scenario_ids).size !== damage_scenario_ids.length) throw new ApiError(422, 'A damage scenario is given twice.')
      if (damage_scenario_ids.length > 0) {
        const known = await damageScenarios.list(projectId, itemId)
        if (!damage_scenario_ids.every((dsId) => known.some((ds) => ds.id === dsId))) throw new ApiError(422, 'A damage scenario is not one of the item.')
      }
      const created = await unwrap(client.POST(collection, { ...inItem(itemId), body: { title: title.trim() } }))
      owners.remember(projectId, created.id, itemId)
      try {
        for (const dsId of damage_scenario_ids) await links.damageScenarios.add(itemId, created.id, dsId)
      } catch (error) {
        // Without its links the new threat scenario is not what was asked for; the links go with it.
        try {
          await unwrap(client.DELETE(member, { ...inThreat(itemId, created.id), headers: requireVersion(created.version) }))
          owners.forget(projectId, created.id)
        } catch { /* Cleanup is best effort; keep the original failure for the caller. */ }
        throw error
      }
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
    linkDamageScenario: async (projectId, id, damageScenarioId) => {
      await links.damageScenarios.add(await owners.itemOf(projectId, id), id, damageScenarioId)
      return relations(projectId, id)
    },
    unlinkDamageScenario: async (projectId, id, damageScenarioId) => {
      const itemId = await owners.itemOf(projectId, id)
      await links.damageScenarios.remove(itemId, id, damageScenarioId)
      await pruneTargets(itemId)
      return relations(projectId, id)
    },
    linkAttackPath: async (projectId, id, attackPathId) => {
      await links.attackPaths.add(await owners.itemOf(projectId, id), id, attackPathId)
      return relations(projectId, id)
    },
    unlinkAttackPath: async (projectId, id, attackPathId) => {
      await links.attackPaths.remove(await owners.itemOf(projectId, id), id, attackPathId)
      return relations(projectId, id)
    },
    risks: riskOf,
    setTargets,
    // Looking up the owner makes sure that the threat scenario is one of the project, as these routes do not name it.
    treatmentDecisions: async (projectId, id) => {
      await owners.itemOf(projectId, id)
      return decisions.list(id)
    },
    createTreatmentDecision: async (projectId, id, body) => {
      await owners.itemOf(projectId, id)
      return decisions.create(id, body)
    },
    updateTreatmentDecision: async (projectId, decision, body) => {
      await owners.itemOf(projectId, decision.threat_scenario_id)
      return decisions.update(decision, body)
    },
    deleteTreatmentDecision: async (projectId, decision) => {
      await owners.itemOf(projectId, decision.threat_scenario_id)
      await decisions.delete(decision)
    },
  }

  return {
    service,
    list: async (projectId, itemId) =>
      (await rawList(projectId, itemId)).map((entry) => ({ id: entry.id, code: entry.display_id, name: entry.title })),
    pruneTargets,
    assetRelations,
  }
}
