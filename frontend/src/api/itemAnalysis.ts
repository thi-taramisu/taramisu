import type { AssetApi } from './assets'
import type { ApiClient } from './client'
import { isNotFound } from './errors'
import type { AnalysedThreat, ItemAnalysis } from './models/analysis'
import type { CiaProperty } from './models/asset'
import type { ImpactRating } from './models/damageScenario'
import type { ItemDefinition } from './models/item'
import type { EntityRef } from './models/tree'
import { readAllPages } from './pagination'
import type { ThreatLinks } from './threatLinks'
import { unwrap } from './unwrap'

// REAL: everything below an item for the views of the whole project. The lists and links are read once per item. The
// ratings, risks and treatment decisions have no list per item, so they take one request per element; an endpoint for
// the whole project would replace this file.

const causeLinks = '/api/v1/item-definitions/{item_definition_id}/damage-scenario-asset-properties'
const targetLinks = '/api/v1/item-definitions/{item_definition_id}/threat-scenario-asset-properties'
const ratingPath = '/api/v1/item-definitions/{item_definition_id}/attack-paths/{attack_path_id}/feasibility-rating'
const risksPath = '/api/v1/threat-scenarios/{threat_scenario_id}/risks'
const decisionsPath = '/api/v1/threat-scenarios/{threat_scenario_id}/risk-treatment-decisions'

/** The adapters of the element types; `./items.ts` passes them. */
export interface ItemAnalysisDependencies {
  getItem(projectId: string, itemId: string): Promise<ItemDefinition>
  assets: Pick<AssetApi, 'list'>
  damageScenarios: {
    list(projectId: string, itemId: string): Promise<{ id: string; code: string; title: string }[]>
    impactRatings(projectId: string, damageScenarioId: string, itemId: string): Promise<ImpactRating[]>
  }
  threatScenarios: { list(projectId: string, itemId: string): Promise<EntityRef[]> }
  attackPaths: { list(projectId: string, itemId: string): Promise<{ id: string; code: string; title: string }[]> }
  links: ThreatLinks
}

const toRef = ({ id, code, title }: { id: string; code: string; title: string }): EntityRef => ({ id, code, name: title })

export function createItemAnalysis(client: ApiClient, { getItem, assets, damageScenarios, threatScenarios, attackPaths, links }: ItemAnalysisDependencies) {
  async function isRated(itemId: string, attackPathId: string) {
    try {
      const rating = await unwrap(client.GET(ratingPath, { params: { path: { item_definition_id: itemId, attack_path_id: attackPathId } } }))
      return rating.feasibility_rating != null
    } catch (error) {
      if (isNotFound(error)) return false
      throw error
    }
  }

  async function risksOf(threatScenarioId: string) {
    const path = { threat_scenario_id: threatScenarioId }
    const [risks, decisions] = await Promise.all([
      unwrap(client.GET(risksPath, { params: { path } })),
      readAllPages(async (query) => (await unwrap(client.GET(decisionsPath, { params: { path, query } }))) ?? []),
    ])
    return { risks, decisions: decisions.map((row) => ({ option: row.treatment_option, riskValueId: row.risk_value_id ?? null })) }
  }

  return async (projectId: string, itemId: string): Promise<ItemAnalysis> => {
    // Also makes sure that the item is one of the project, as the routes below it do not name the project.
    const definition = await getItem(projectId, itemId)
    const path = { item_definition_id: itemId }
    const [declared, damages, threats, paths, causes, targets, damageLinks, pathLinks] = await Promise.all([
      assets.list(projectId, itemId),
      damageScenarios.list(projectId, itemId),
      threatScenarios.list(projectId, itemId),
      attackPaths.list(projectId, itemId),
      readAllPages(async (query) => (await unwrap(client.GET(causeLinks, { params: { path, query } }))) ?? []),
      readAllPages(async (query) => (await unwrap(client.GET(targetLinks, { params: { path, query } }))) ?? []),
      links.damageScenarios.list(itemId),
      links.attackPaths.list(itemId),
    ])
    const linkedPaths = new Set(pathLinks.map((link) => link.otherId))
    const analysed = new Set(pathLinks.map((link) => link.threatScenarioId))
    const [ratings, risks, ratedAlone] = await Promise.all([
      Promise.all(damages.map((damage) => damageScenarios.impactRatings(projectId, damage.id, itemId))),
      // Without an attack path there is no feasibility, so no risk value and nothing to decide.
      Promise.all(threats.map((threat) => (analysed.has(threat.id) ? risksOf(threat.id) : null))),
      // The risks name the rating of the linked attack paths already.
      Promise.all(paths.map((entry) => !linkedPaths.has(entry.id) && isRated(itemId, entry.id))),
    ])
    const rated = new Set(risks.flatMap((entry) => entry?.risks.attack_paths ?? []).filter((entry) => entry.feasibility_rating).map((entry) => entry.id))

    const properties = new Map(declared.flatMap((asset) => asset.properties.flatMap(({ id, property }): [string, { asset: EntityRef; property: CiaProperty }][] =>
      id ? [[id, { asset: { id: asset.id, code: asset.code, name: asset.name }, property }]] : [])))
    const causeIdsOf = (damageId: string) => causes.filter((link) => link.damage_scenario_id === damageId).map((link) => link.asset_cybersecurity_property_id)
    const named = <Link extends { asset_cybersecurity_property_id: string }>(ids: string[], among?: Link[]) =>
      ids.filter((id) => !among || among.some((link) => link.asset_cybersecurity_property_id === id)).flatMap((id) => properties.get(id) ?? [])

    const scenarios = damages.map((damage, index) => ({
      ...toRef(damage),
      causes: named(causeIdsOf(damage.id)).map(({ asset, property }) => ({ assetId: asset.id, property })),
      threatScenarioIds: damageLinks.filter((link) => link.otherId === damage.id).map((link) => link.threatScenarioId),
      impactRatings: ratings[index].map(({ id, impact_category, rating_value }) => ({ id, impact_category, rating_value })),
    }))
    return {
      item: { id: definition.id, code: '', name: definition.name },
      definition,
      assets: declared.map((asset) => ({ id: asset.id, code: asset.code, name: asset.name, properties: asset.properties.map(({ property }) => property) })),
      damageScenarios: scenarios,
      threatScenarios: threats.map((threat, index): AnalysedThreat => {
        const own = risks[index]
        const ownTargets = targets.filter((link) => link.threat_scenario_id === threat.id)
        const feasibility = own?.risks.feasibility
        return {
          ...threat,
          risks: {
            damageScenarios: scenarios.filter((damage) => damage.threatScenarioIds.includes(threat.id)).map(({ id, code, name, impactRatings }) => ({
              id, code, name, impactRatings, targetedCauses: named(causeIdsOf(id), ownTargets),
            })),
            attackPaths: (own?.risks.attack_paths ?? []).map((entry) => {
              const listed = paths.find(({ id }) => id === entry.id)
              return { id: entry.id, code: listed?.code ?? '', name: listed?.title ?? '', feasibility: entry.feasibility_rating, isPartial: entry.is_partial_early_stage }
            }),
            feasibility: feasibility ? { rating: feasibility.rating, attackPathId: feasibility.attack_path_id } : null,
            riskValues: own?.risks.risk_values ?? [],
          },
          decisions: own?.decisions ?? [],
        }
      }),
      attackPaths: paths.map((entry, index) => ({ ...toRef(entry), rated: ratedAlone[index] || rated.has(entry.id) })),
    }
  }
}
