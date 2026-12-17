import type { ApiClient } from './client'
import { ApiError, isNotFound } from './errors'
import { isExampleProject } from '../test/mocks/data/headlamp'
import type { AttackFeasibilityRating, AttackPath, AttackStep } from './models/attackPath'
import { readAllPages } from './pagination'
import type { components } from './schema'
import type { AttackPathService } from './services/attackPaths'
import type { ItemService } from './services/items'
import type { EntityRef } from './models/tree'
import { createThreatLinks } from './threatLinks'
import { unwrap } from './unwrap'

type Schemas = components['schemas']
const collection = '/api/v1/item-definitions/{item_definition_id}/attack-paths'
const member = '/api/v1/item-definitions/{item_definition_id}/attack-paths/{id}'
const ratingPath = '/api/v1/item-definitions/{item_definition_id}/attack-paths/{attack_path_id}/feasibility-rating'
const key = (projectId: string, id: string) => `${projectId}/${id}`

function isStepList(steps: unknown): steps is AttackStep[] {
  return Array.isArray(steps) && steps.every((step: unknown) =>
    typeof step === 'object' && step !== null && 'description' in step && typeof step.description === 'string' && Object.keys(step).length === 1)
}

function toPath(path: Schemas['AttackPathBody']): AttackPath {
  const { attack_steps_and_weaknesses: steps, ...rest } = path
  // The API allows arbitrary JSON. An unfamiliar format still loads, but its steps stay read-only so that a save
  // cannot discard them; throwing here would hide the path and every path listed after it.
  const unsupported = steps != null && !isStepList(steps)
  return {
    ...rest,
    code: path.display_id,
    analysis_approach: path.analysis_approach ?? null,
    attack_steps_and_weaknesses: unsupported ? null : (steps as AttackStep[] | null | undefined) ?? null,
    ...(unsupported && { unsupported_steps: true as const }),
  }
}

function toRating(rating: Schemas['AttackFeasibilityRatingBody']): AttackFeasibilityRating {
  return {
    ...rating,
    ap_elapsed_time: rating.ap_elapsed_time ?? null,
    ap_specialist_expertise: rating.ap_specialist_expertise ?? null,
    ap_knowledge_of_item: rating.ap_knowledge_of_item ?? null,
    ap_window_of_opportunity: rating.ap_window_of_opportunity ?? null,
    ap_equipment: rating.ap_equipment ?? null,
    ap_total_score: rating.ap_total_score ?? null,
    feasibility_rating: rating.feasibility_rating ?? null,
    rationale: rating.rationale ?? null,
  }
}

function versionHeaders(version?: number) {
  if (version === undefined) throw new ApiError(428, 'Reload the record before changing it.')
  return { 'If-Match': `"${version}"` }
}

/** What the attack paths need of the threat scenarios of an item; `./items.ts` passes their adapter. */
export interface AttackPathThreats {
  /** The threat scenarios of an item, to name the linked ones. */
  list(projectId: string, itemId: string): Promise<EntityRef[]>
}

/** Real attack paths; headlamp stays in memory. Flat UI URLs resolve the owner only inside the requested project. */
export function createAttackPathApi(client: ApiClient, items: ItemService, example: AttackPathService, threatScenarios: AttackPathThreats): AttackPathService {
  const threatLinks = createThreatLinks(client).attackPaths
  // Routing hints only: responses still come from the API, and item ownership is checked on every call.
  const owners = new Map<string, string>()
  const lookups = new Map<string, Promise<string>>()

  function remember(projectId: string, path: Schemas['AttackPathBody']) {
    owners.set(key(projectId, path.id), path.item_definition_id)
    return toPath(path)
  }

  async function list(projectId: string, itemId: string) {
    if (isExampleProject(projectId)) return example.list(projectId, itemId)
    // Checks both project access and ownership before using the item-scoped endpoint.
    await items.get(projectId, itemId)
    const all = await readAllPages(async (query) => (await unwrap(client.GET(collection, { params: { path: { item_definition_id: itemId }, query } }))) ?? [])
    return all.map((path) => remember(projectId, path))
  }

  async function findOwner(projectId: string, id: string) {
    for (const item of await items.list(projectId)) {
      await list(projectId, item.id)
      const owner = owners.get(key(projectId, id))
      if (owner) return owner
    }
    throw new ApiError(404, 'Attack path not found.')
  }

  async function scope(projectId: string, id: string) {
    const cacheKey = key(projectId, id)
    let owner = owners.get(cacheKey)
    if (owner) {
      // A cached item can have been deleted, moved or become inaccessible since it was listed.
      try {
        await items.get(projectId, owner)
      } catch (error) {
        owners.delete(cacheKey)
        throw error
      }
    } else {
      let lookup = lookups.get(cacheKey)
      if (!lookup) {
        lookup = findOwner(projectId, id).finally(() => lookups.delete(cacheKey))
        lookups.set(cacheKey, lookup)
      }
      owner = await lookup
    }
    return { item_definition_id: owner, id, attack_path_id: id }
  }

  async function get(projectId: string, id: string) {
    if (isExampleProject(projectId)) return example.get(projectId, id)
    try {
      return remember(projectId, await unwrap(client.GET(member, { params: { path: await scope(projectId, id) } })))
    } catch (error) {
      if (isNotFound(error)) owners.delete(key(projectId, id))
      throw error
    }
  }

  async function relations(projectId: string, id: string) {
    const { item_definition_id: itemId } = await scope(projectId, id)
    const threatIds = (await threatLinks.list(itemId)).filter((link) => link.otherId === id).map((link) => link.threatScenarioId)
    const named = threatIds.length ? await threatScenarios.list(projectId, itemId) : []
    return { threatScenarios: named.filter((threat) => threatIds.includes(threat.id)) }
  }

  return {
    list,
    get,
    create: async (projectId, body) => {
      if (isExampleProject(projectId)) return example.create(projectId, body)
      const itemId = body.item_definition_id
      if (new Set(body.threat_scenario_ids).size !== body.threat_scenario_ids.length) throw new ApiError(422, 'A threat scenario is given twice.')
      await items.get(projectId, itemId)
      if (body.threat_scenario_ids.length) {
        const known = await threatScenarios.list(projectId, itemId)
        if (!body.threat_scenario_ids.every((threatId) => known.some((threat) => threat.id === threatId))) throw new ApiError(422, 'A threat scenario is not one of the item.')
      }
      const created = await unwrap(client.POST(collection, { params: { path: { item_definition_id: itemId } }, body: { title: body.title.trim() } }))
      try {
        for (const threatId of body.threat_scenario_ids) await threatLinks.add(itemId, threatId, created.id)
      } catch (error) {
        // Without its links the new attack path is not what was asked for; the links go with it.
        try {
          await unwrap(client.DELETE(member, { params: { path: { item_definition_id: itemId, id: created.id } }, headers: versionHeaders(created.version) }))
        } catch { /* Cleanup is best effort; keep the original failure for the caller. */ }
        throw error
      }
      return remember(projectId, created)
    },
    update: async (projectId, id, body, version) => {
      if (isExampleProject(projectId)) return example.update(projectId, id, body, version)
      const headers = versionHeaders(version)
      const path = await get(projectId, id)
      if (path.unsupported_steps && body.attack_steps_and_weaknesses !== undefined) {
        throw new ApiError(422, 'This attack path uses an unsupported attack step format.')
      }
      return remember(projectId, await unwrap(client.PATCH(member, {
        params: { path: { item_definition_id: path.item_definition_id, id } }, headers, body,
      })))
    },
    delete: async (projectId, id, version) => {
      if (isExampleProject(projectId)) return example.delete(projectId, id, version)
      const headers = versionHeaders(version)
      await unwrap(client.DELETE(member, { params: { path: await scope(projectId, id) }, headers }))
      owners.delete(key(projectId, id))
    },
    rating: async (projectId, id) => {
      if (isExampleProject(projectId)) return example.rating(projectId, id)
      // A missing rating is only an empty state while the path itself still exists.
      const owner = await get(projectId, id)
      const path = { item_definition_id: owner.item_definition_id, attack_path_id: id }
      try {
        return toRating(await unwrap(client.GET(ratingPath, { params: { path } })))
      } catch (error) {
        if (isNotFound(error)) return null
        throw error
      }
    },
    updateRating: async (projectId, id, body, version) => {
      if (isExampleProject(projectId)) return example.updateRating(projectId, id, body, version)
      // PUT replaces the rating; omitted optional values clear previous factors and rationale.
      const input: Schemas['FeasibilityRatingInputBody'] = {
        rating_method: 'ATTACK_POTENTIAL',
        ap_elapsed_time: body.ap_elapsed_time ?? undefined,
        ap_specialist_expertise: body.ap_specialist_expertise ?? undefined,
        ap_knowledge_of_item: body.ap_knowledge_of_item ?? undefined,
        ap_window_of_opportunity: body.ap_window_of_opportunity ?? undefined,
        ap_equipment: body.ap_equipment ?? undefined,
        ap_total_score: body.ap_total_score ?? undefined,
        feasibility_rating: body.feasibility_rating ?? undefined,
        rationale: body.rationale ?? undefined,
      }
      const headers = version === undefined ? { 'If-None-Match': '*' } : versionHeaders(version)
      return toRating(await unwrap(client.PUT(ratingPath, { params: { path: await scope(projectId, id) }, headers, body: input })))
    },
    deleteRating: async (projectId, id, version) => {
      if (isExampleProject(projectId)) return example.deleteRating(projectId, id, version)
      const headers = versionHeaders(version)
      await unwrap(client.DELETE(ratingPath, { params: { path: await scope(projectId, id) }, headers }))
    },
    relations: (projectId, id) => isExampleProject(projectId) ? example.relations(projectId, id) : relations(projectId, id),
    linkThreatScenario: async (projectId, id, threatId) => {
      if (isExampleProject(projectId)) return example.linkThreatScenario(projectId, id, threatId)
      await threatLinks.add((await scope(projectId, id)).item_definition_id, threatId, id)
      return relations(projectId, id)
    },
    unlinkThreatScenario: async (projectId, id, threatId) => {
      if (isExampleProject(projectId)) return example.unlinkThreatScenario(projectId, id, threatId)
      await threatLinks.remove((await scope(projectId, id)).item_definition_id, threatId, id)
      return relations(projectId, id)
    },
  }
}
