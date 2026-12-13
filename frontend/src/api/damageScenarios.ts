import { QueryClient } from '@tanstack/react-query'
import { createScenarioScope, metadata, type RecordMetadata } from './damageScenarioScope'
import { requireVersion } from './versions'
import type { ApiClient } from './client'
import { ApiError } from './errors'
import type { components } from './schema'
import type { CiaProperty, ItemAsset } from './models/asset'
import type { DamageScenario, DamageScenarioRelations, ImpactRating } from './models/damageScenario'
import type { DamageScenarioService } from './services/damageScenarios'
import type { ItemService } from './services/items'
import { isExampleProject } from './mocks/data/headlamp'
import { unwrap } from './unwrap'
import { readAllPages, type PageRequest } from './pagination'
import { withParents, type EntityRef } from './models/tree'
import { createThreatLinks } from './threatLinks'

type Schemas = components['schemas']
const collection = '/api/v1/item-definitions/{item_definition_id}/damage-scenarios'
const member = '/api/v1/item-definitions/{item_definition_id}/damage-scenarios/{id}'
const ratings = '/api/v1/item-definitions/{item_definition_id}/damage-scenarios/{damage_scenario_id}/impact-ratings'
const ratingMember =
  '/api/v1/item-definitions/{item_definition_id}/damage-scenarios/{damage_scenario_id}/impact-ratings/{id}'
const links = '/api/v1/item-definitions/{item_definition_id}/damage-scenario-asset-properties'
const linkMember = '/api/v1/item-definitions/{item_definition_id}/damage-scenario-asset-properties/{id}'
const propertyNames = { CONFIDENTIALITY: 'C', INTEGRITY: 'I', AVAILABILITY: 'A' } as const

const inItem = (itemId: string) => ({ params: { path: { item_definition_id: itemId } } })
const pageInItem = (itemId: string, query: PageRequest) => ({
  params: { path: { item_definition_id: itemId }, query },
})
const ifMatch = requireVersion
const inScenario = (itemId: string, id: string) => ({ params: { path: { item_definition_id: itemId, id } } })
const inRatings = (itemId: string, id: string) => ({
  params: { path: { item_definition_id: itemId, damage_scenario_id: id } },
})

function scenarioView(row: Schemas['DamageScenarioBody'] & RecordMetadata): DamageScenario {
  return {
    ...row,
    code: row.display_id ?? '',
    functionality_adverse_relation: row.functionality_adverse_relation ?? null,
    road_user_harm_description: row.road_user_harm_description ?? null,
  }
}
function ratingView(row: Schemas['ImpactRatingBody'] & RecordMetadata): ImpactRating {
  return {
    ...row,
    rating_value: row.rating_value ?? null,
    omission_or_rating_rationale: row.omission_or_rating_rationale ?? null,
    is_omitted_by_pm_15_07: row.is_omitted_by_pm_15_07 ?? false,
    reused_from_functional_safety: row.reused_from_functional_safety ?? false,
  }
}

/** What the damage scenarios need of the threat scenarios of an item; `./items.ts` passes their adapter. */
export interface DamageScenarioThreats {
  /** The threat scenarios of an item, to name the linked ones. */
  list(projectId: string, itemId: string): Promise<EntityRef[]>
  /** Removes the targets that no longer lead to a linked damage scenario, after a cause or link was taken away. */
  pruneTargets(itemId: string): Promise<void>
}

/** Real API scoped through the project's items; the Headlamp example stays in its own mock store. */
export function createDamageScenarioApi(
  client: ApiClient,
  items: ItemService,
  example: DamageScenarioService,
  threatScenarios: DamageScenarioThreats,
  queryClient = new QueryClient(),
) {
  const scope = createScenarioScope(client, items)
  const threatLinks = createThreatLinks(client).damageScenarios
  const list = async (projectId: string, itemId: string) => (await scope.list(projectId, itemId)).map(scenarioView)
  async function loadAssets(projectId: string, itemId: string) {
    await scope.checkItem(projectId, itemId)
    const rows = await readAllPages((query) =>
      unwrap(client.GET('/api/v1/item-definitions/{item_definition_id}/assets', pageInItem(itemId, query))).then((page) => page ?? []),
    )
    return Promise.all(
      rows.map(async (asset) => {
        const properties = await readAllPages((query) =>
          unwrap(
            client.GET('/api/v1/item-definitions/{item_definition_id}/assets/{asset_id}/cybersecurity-properties', {
              params: { path: { item_definition_id: itemId, asset_id: asset.id }, query },
            }),
          ).then((page) => page ?? []),
        )
        return { asset, properties }
      }),
    )
  }
  const assets = (projectId: string, itemId: string) => queryClient.fetchQuery({
    queryKey: ['projects', projectId, 'damage-asset-metadata', itemId],
    queryFn: () => loadAssets(projectId, itemId), staleTime: 30_000,
  })
  async function assetViews(projectId: string, itemId: string): Promise<ItemAsset[]> {
    return (await assets(projectId, itemId)).map(({ asset, properties }) => ({
      id: asset.id,
      code: metadata(asset).display_id ?? '',
      name: asset.name,
      component: '',
      properties: properties.map((p) => propertyNames[p.property_type]),
      damageScenarios: null,
      threatScenarios: null,
      maxRisk: null,
    }))
  }
  async function relations(projectId: string, id: string, itemHint?: string): Promise<DamageScenarioRelations> {
    const itemId = await scope.resolve(projectId, id, itemHint)
    const [allAssets, propertyLinks, threats] = await Promise.all([
      assets(projectId, itemId),
      readAllPages((query) => unwrap(client.GET(links, pageInItem(itemId, query))).then((page) => page ?? [])),
      threatLinks.list(itemId),
    ])
    const threatIds = threats.filter((link) => link.otherId === id).map((link) => link.threatScenarioId)
    const named = threatIds.length ? await threatScenarios.list(projectId, itemId) : []
    return {
      assets: allAssets.flatMap(({ asset, properties }) => {
        const linked = properties.filter((p) =>
          propertyLinks?.some(
            (link) => link.damage_scenario_id === id && link.asset_cybersecurity_property_id === p.id,
          ),
        )
        return linked.length
          ? [
              {
                id: asset.id,
                name: asset.name,
                code: metadata(asset).display_id ?? '',
                properties: properties.map((p) => propertyNames[p.property_type]),
                linkedProperties: linked.map((p) => propertyNames[p.property_type]),
              },
            ]
          : []
      }),
      threatScenarios: named.filter((threat) => threatIds.includes(threat.id)),
    }
  }
  async function setAsset(projectId: string, id: string, assetId: string, selected: CiaProperty[], itemHint?: string) {
    const itemId = await scope.resolve(projectId, id, itemHint)
    const asset = (await assets(projectId, itemId)).find((entry) => entry.asset.id === assetId)
    if (!asset) throw new ApiError(404, 'Asset not found.')
    const desired = asset.properties.filter((p) => selected.includes(propertyNames[p.property_type]))
    if (new Set(selected).size !== selected.length || desired.length !== selected.length)
      throw new ApiError(422, 'Invalid asset properties.')
    const existing = (await readAllPages((query) => unwrap(client.GET(links, pageInItem(itemId, query))).then((page) => page ?? []))).filter(
      (link) =>
        link.damage_scenario_id === id && asset.properties.some((p) => p.id === link.asset_cybersecurity_property_id),
    )
    // Add first. Retrying after a partial failure re-reads persisted links and does not duplicate them.
    for (const property of desired) {
      if (!existing.some((link) => link.asset_cybersecurity_property_id === property.id)) {
        await unwrap(
          client.POST(links, {
            ...inItem(itemId),
            body: { damage_scenario_id: id, asset_cybersecurity_property_id: property.id },
          }),
        )
      }
    }
    const removed = existing.filter((link) => !desired.some((p) => p.id === link.asset_cybersecurity_property_id))
    for (const link of removed)
      await unwrap(client.DELETE(linkMember, { ...inScenario(itemId, link.id), headers: ifMatch(metadata(link).version) }))
    // A removed property may have been the only reason a threat scenario could target it.
    if (removed.length) await threatScenarios.pruneTargets(itemId)
    return relations(projectId, id, itemId)
  }

  const real: DamageScenarioService = {
    create: async (projectId, body) => {
      await scope.checkItem(projectId, body.item_definition_id)
      if (body.asset_properties.length) {
        const available = await assets(projectId, body.item_definition_id)
        for (const link of body.asset_properties) {
          if (
            !available.some(
              ({ asset, properties }) =>
                asset.id === link.asset_id && properties.some((p) => propertyNames[p.property_type] === link.property),
            )
          )
            throw new ApiError(422, 'Invalid asset property.')
        }
      }
      const row = await unwrap(
        client.POST(collection, { ...inItem(body.item_definition_id), body: { title: body.title.trim() } }),
      )
      scope.remember(projectId, row.id, body.item_definition_id)
      try {
        for (const assetId of new Set(body.asset_properties.map((link) => link.asset_id))) {
          await setAsset(
            projectId,
            row.id,
            assetId,
            body.asset_properties.filter((link) => link.asset_id === assetId).map((link) => link.property),
            body.item_definition_id,
          )
        }
      } catch (error) {
        try {
          await unwrap(client.DELETE(member, { ...inScenario(body.item_definition_id, row.id), headers: ifMatch(metadata(row).version) }))
        } catch { /* Cleanup is best effort; keep the original failure for the caller. */ }
        throw error
      }
      return scenarioView(row)
    },
    get: async (projectId, id, itemHint) => {
      const itemId = await scope.resolve(projectId, id, itemHint)
      return scenarioView(await unwrap(client.GET(member, inScenario(itemId, id))))
    },
    update: async (projectId, id, { expectedVersion, ...body }, itemHint) => {
      const headers = ifMatch(expectedVersion)
      const itemId = await scope.resolve(projectId, id, itemHint)
      return scenarioView(await unwrap(client.PATCH(member, { ...inScenario(itemId, id), headers, body })))
    },
    delete: async (projectId, id, expectedVersion, itemHint) => {
      const headers = ifMatch(expectedVersion)
      const itemId = await scope.resolve(projectId, id, itemHint)
      await unwrap(client.DELETE(member, { ...inScenario(itemId, id), headers }))
      // The links of the damage scenario go with it, so the targets they allowed may no longer lead anywhere.
      await threatScenarios.pruneTargets(itemId)
    },
    impactRatings: async (projectId, id, itemHint) => {
      const itemId = await scope.resolve(projectId, id, itemHint)
      return ((await unwrap(client.GET(ratings, inRatings(itemId, id)))) ?? []).map(ratingView)
    },
    updateImpactRatings: async (projectId, id, body, itemHint) => {
      const itemId = await scope.resolve(projectId, id, itemHint)
      const ratingScope = inRatings(itemId, id)
      const existing = (await unwrap(client.GET(ratings, ratingScope))) ?? []
      if (new Set(body.map((r) => r.impact_category)).size !== body.length)
        throw new ApiError(422, 'Duplicate impact categories.')
      // Validate every existing row before writing any category.
      for (const rating of body) if (existing.some((row) => row.impact_category === rating.impact_category)) ifMatch(rating.expectedVersion)
      for (const { expectedVersion, ...rating } of body) {
        const fields: Schemas['ImpactRatingFields'] = {
          ...rating,
          rating_value: rating.rating_value ?? undefined,
          omission_or_rating_rationale: rating.omission_or_rating_rationale ?? undefined,
        }
        const stored = existing.find((r) => r.impact_category === rating.impact_category)
        if (stored)
          await unwrap(
            client.PUT(ratingMember, { headers: ifMatch(expectedVersion), params: { path: { ...ratingScope.params.path, id: stored.id } }, body: fields }),
          )
        else await unwrap(client.POST(ratings, { ...ratingScope, body: fields }))
      }
      return ((await unwrap(client.GET(ratings, ratingScope))) ?? []).map(ratingView)
    },
    relations,
    linkAsset: setAsset,
    unlinkAsset: (projectId, id, assetId, hint) => setAsset(projectId, id, assetId, [], hint),
    linkThreatScenario: async (projectId, id, threatId, itemHint) => {
      const itemId = await scope.resolve(projectId, id, itemHint)
      await threatLinks.add(itemId, threatId, id)
      return relations(projectId, id, itemId)
    },
    unlinkThreatScenario: async (projectId, id, threatId, itemHint) => {
      const itemId = await scope.resolve(projectId, id, itemHint)
      // Threat damage links have no version, so they are removed without If-Match.
      await threatLinks.remove(itemId, threatId, id)
      await threatScenarios.pruneTargets(itemId)
      return relations(projectId, id, itemId)
    },
  }
  const target = (projectId: string) => (isExampleProject(projectId) ? example : real)
  const service: DamageScenarioService = {
    create: (p, body) => target(p).create(p, body),
    get: (p, id, hint) => target(p).get(p, id, hint),
    update: (p, id, body, hint) => target(p).update(p, id, body, hint),
    delete: (p, id, version, hint) => target(p).delete(p, id, version, hint),
    impactRatings: (p, id, hint) => target(p).impactRatings(p, id, hint),
    updateImpactRatings: (p, id, body, hint) => target(p).updateImpactRatings(p, id, body, hint),
    relations: (p, id, hint) => target(p).relations(p, id, hint),
    linkAsset: (p, id, assetId, properties, hint) => target(p).linkAsset(p, id, assetId, properties, hint),
    unlinkAsset: (p, id, assetId, hint) => target(p).unlinkAsset(p, id, assetId, hint),
    linkThreatScenario: (p, id, threatId, hint) => target(p).linkThreatScenario(p, id, threatId, hint),
    unlinkThreatScenario: (p, id, threatId, hint) => target(p).unlinkThreatScenario(p, id, threatId, hint),
  }
  const tree = (projectId: string, itemId: string) => queryClient.fetchQuery({
    queryKey: ['projects', projectId, 'items', itemId, 'damage-tree'],
    queryFn: async () => {
      const [rows, propertyLinks] = await Promise.all([
        list(projectId, itemId),
        readAllPages((query) => unwrap(client.GET(links, pageInItem(itemId, query))).then((page) => page ?? [])),
      ])
      // The links name the property only, so the assets are read for their properties, if there is a link at all.
      const declared = propertyLinks.length ? await assets(projectId, itemId) : []
      const nodes = rows.map((row) => {
        const linked = new Set(propertyLinks.filter((link) => link.damage_scenario_id === row.id).map((link) => link.asset_cybersecurity_property_id))
        return withParents({ type: 'damage-scenarios', id: row.id, name: row.title, code: row.code },
          declared.filter(({ properties }) => properties.some((p) => linked.has(p.id))).map(({ asset }) => asset.id))
      })
      // By the links, not the parents: the assets are cached, so a property added meanwhile may be missing there.
      const hasLink = (id: string) => propertyLinks.some((link) => link.damage_scenario_id === id)
      return { children: nodes.filter((node) => hasLink(node.id)), unassigned: nodes.filter((node) => !hasLink(node.id)) }
    },
    staleTime: 30_000,
  })
  return { service, list, tree, assets: assetViews }
}
