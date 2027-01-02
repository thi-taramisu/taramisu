import { ApiError } from '../../api/errors'
import type { CiaProperty, ItemAsset } from '../../api/models/asset'
import type { DamageScenario, DamageScenarioRelations, ImpactRatingBody } from '../../api/models/damageScenario'
import { ITEM_NAME_MAX_LENGTH, type ItemDefinition } from '../../api/models/item'
import type { ItemApi, ItemContentService } from '../../api/services/items'
import type { ProjectService } from '../../api/services/projects'
import type { SearchService } from '../../api/services/search'
import { createMockProjectApi } from './mockProjectApi'
import { createMockSearchService, type SearchDocument } from './mockSearch'
import { exampleProject, headlampAssetDetails, headlampAssets, headlampItem, headlampRisks } from './data/headlamp'
import { headlampDamageScenarioLinks, headlampDamageScenarios, headlampImpactRatings } from './data/headlampDamageScenarios'
import {
  headlampAttackFeasibilityRatings,
  headlampAttackPaths,
  headlampThreatAttackPathLinks,
  headlampThreatDamageLinks,
  headlampThreatScenarios,
  headlampThreatTargets,
} from './data/headlampThreatScenarios'
import {
  addThreatDamageLink,
  linkedThreatScenarios,
  removeThreatDamageLink,
  renameNodes,
  run,
  syncLinks,
  titleRef,
  unassignedNodes,
  validateTitle,
  type StoredItem,
} from './mockStore'
import { createMockAnalysis } from './mockAnalysis'
import { createMockAssetService } from './mockAssets'
import { createMockAttackPathService } from './mockAttackPaths'
import { summarizeMockProject } from './mockProjectSummary'
import { createMockThreatScenarioService, decideRisks } from './mockThreatScenarios'

// In-memory item API for UI tests.

function seed(moreItems: StoredItem[]): Map<string, StoredItem> {
  const [headlamp] = exampleProject.tree
  const entry = structuredClone({
    item: headlampItem,
    children: headlamp.children ?? [],
    assets: headlampAssets.map((asset) => ({ ...asset, ...headlampAssetDetails[asset.id] })),
    risks: headlampRisks,
    damageScenarios: headlampDamageScenarios,
    damageScenarioLinks: headlampDamageScenarioLinks,
    impactRatings: headlampImpactRatings,
    threatScenarios: headlampThreatScenarios,
    threatDamageLinks: headlampThreatDamageLinks,
    threatAttackPathLinks: headlampThreatAttackPathLinks,
    attackPaths: headlampAttackPaths,
    attackFeasibilityRatings: headlampAttackFeasibilityRatings,
    threatTargets: headlampThreatTargets,
    riskValues: [],
    treatmentDecisions: [],
  })
  decideRisks(entry, 'ts-01', 'REDUCING')
  return new Map([entry, ...moreItems].map((stored) => [stored.item.id, stored]))
}

function validateName(name: string | undefined) {
  if (name === undefined) return undefined
  const trimmed = name.trim()
  if (!trimmed || trimmed.length > ITEM_NAME_MAX_LENGTH) {
    throw new ApiError(422, `Name must be 1 to ${ITEM_NAME_MAX_LENGTH} characters.`)
  }
  return trimmed
}

// Same rules as the CHECK and UNIQUE constraints of `impact_rating` in backend/db/schema.sql.
function validateImpactRatings(body: ImpactRatingBody[]) {
  const categories = new Set(body.map((rating) => rating.impact_category))
  if (categories.size !== body.length) throw new ApiError(422, 'Each impact category can only be rated once.')
  for (const rating of body) {
    if (rating.is_omitted_by_pm_15_07 !== (rating.rating_value === 'OMITTED')) {
      throw new ApiError(422, 'is_omitted_by_pm_15_07 must be true exactly for OMITTED ratings.')
    }
    if (rating.reused_from_functional_safety && rating.impact_category !== 'SAFETY') {
      throw new ApiError(422, 'Only safety ratings can be reused from functional safety.')
    }
  }
}

// Same rules as the foreign key and UNIQUE constraint of `damage_scenario_asset_property`, and [RQ-15-02].
function validateAssetProperties(asset: ItemAsset, properties: CiaProperty[]) {
  if (properties.length === 0) throw new ApiError(422, 'A link needs at least one property.')
  if (new Set(properties).size !== properties.length) throw new ApiError(422, 'Each asset property can only be linked once.')
  const missing = properties.find((property) => !asset.properties.includes(property))
  if (missing) throw new ApiError(422, `Asset ${asset.id} has no property ${missing}.`)
}

function relationsOf(entry: StoredItem, damageScenarioId: string): DamageScenarioRelations {
  const links = entry.damageScenarioLinks.filter((link) => link.damage_scenario_id === damageScenarioId)
  return {
    assets: entry.assets.flatMap(({ id, code, name, properties }) => {
      const linkedProperties = links.filter((link) => link.asset_id === id).map((link) => link.property)
      return linkedProperties.length ? [{ id, code, name, properties, linkedProperties }] : []
    }),
    threatScenarios: linkedThreatScenarios(entry, damageScenarioId).map(titleRef),
  }
}

/**
 * In-memory implementation of the item API, seeded with the headlamp example. Each call returns
 * copies, so callers cannot change the stored state by accident. `moreItems` are stored next to the headlamp item.
 */
export function createMockItemApi(projects: ProjectService = createMockProjectApi(), moreItems: StoredItem[] = []): ItemApi & {
  content: Required<ItemContentService>
  projects: ProjectService
  search: SearchService
  /** Search over the stored elements with another project service, e.g. the real one. */
  searchWith: (projects: ProjectService) => SearchService
} {
  const db = seed(moreItems)
  // Last item number per project, from the seeded items on.
  const lastItemNumber = new Map<string, number>()
  for (const { item } of db.values()) {
    const number = Number(item.display_id.slice('IT-'.length))
    lastItemNumber.set(item.tara_project_id, Math.max(lastItemNumber.get(item.tara_project_id) ?? 0, number))
  }

  function find(projectId: string, itemId: string) {
    const entry = db.get(itemId)
    if (!entry || entry.item.tara_project_id !== projectId) throw new ApiError(404, 'Item definition not found.')
    return entry
  }

  function findDamageScenario(projectId: string, damageScenarioId: string) {
    for (const entry of db.values()) {
      const scenario = entry.damageScenarios.find((ds) => ds.id === damageScenarioId)
      if (scenario && entry.item.tara_project_id === projectId) return { entry, scenario }
    }
    throw new ApiError(404, 'Damage scenario not found.')
  }

  const threatService = createMockThreatScenarioService(db)

  const documents = (): SearchDocument[] => [...db.values()].flatMap((entry) => {
    const { item, assets, damageScenarios, threatScenarios, attackPaths } = entry
    const common = { projectId: item.tara_project_id, item: { id: item.id, name: item.name } }
    return [
      { ...common, type: 'items' as const, id: item.id, name: item.name },
      ...assets.map((a) => ({ ...common, type: 'assets' as const, id: a.id, code: a.code, name: a.name })),
      ...damageScenarios.map((ds) => ({ ...common, type: 'damage-scenarios' as const, id: ds.id, code: ds.code, name: ds.title })),
      ...threatScenarios.map((ts) => ({ ...common, type: 'threat-scenarios' as const, id: ts.id, code: ts.code, name: ts.title })),
      ...attackPaths.map((ap) => ({ ...common, type: 'attack-paths' as const, id: ap.id, code: ap.code, name: ap.title })),
    ]
  })

  const summaryFor = (id: string) => summarizeMockProject([...db.values()].filter(entry => entry.item.tara_project_id === id))
  const projectList: ProjectService = {
    ...projects,
    list: async () => (await projects.list()).map(project => ({
      ...project, summary: summaryFor(project.id),
    })),
  }
  return {
    projects: projectList,
    search: createMockSearchService(projectList, documents),
    searchWith: (other) => createMockSearchService(other, documents),
    items: {
      list: (projectId, page) => run(() => {
        const items = [...db.values()].map((entry) => entry.item).filter((item) => item.tara_project_id === projectId)
        return page ? items.slice(page.offset, page.offset + page.limit) : items
      }),
      get: (projectId, itemId) => run(() => find(projectId, itemId).item),
      create: (projectId, body) =>
        run(() => {
          // Like the backend: numbered per project and never reused, so a deleted item leaves a gap.
          const number = (lastItemNumber.get(projectId) ?? 0) + 1
          lastItemNumber.set(projectId, number)
          const item: ItemDefinition = {
            lifecycle_phase: null,
            item_definition_wp_09_01: null,
            cybersecurity_specs_wp_10_01: null,
            architectural_design: null,
            boundary: null,
            functions: null,
            operational_environment: null,
            ...body,
            name: validateName(body.name)!,
            id: crypto.randomUUID(),
            tara_project_id: projectId,
            display_id: `IT-${number}`,
            version: 1,
            created_at: new Date().toISOString(),
          }
          db.set(item.id, {
            item,
            children: [],
            assets: [],
            risks: [],
            damageScenarios: [],
            damageScenarioLinks: [],
            impactRatings: [],
            threatScenarios: [],
            threatDamageLinks: [],
            threatAttackPathLinks: [],
            attackPaths: [],
            attackFeasibilityRatings: [],
            threatTargets: [],
            riskValues: [],
            treatmentDecisions: [],
          })
          return item
        }),
      update: (projectId, itemId, body) =>
        run(() => {
          const entry = find(projectId, itemId)
          const name = validateName(body.name)
          // Like the backend: every saved change raises the version.
          entry.item = { ...entry.item, ...body, ...(name === undefined ? {} : { name }), version: entry.item.version + 1 }
          return entry.item
        }),
      // Deletes the elements below the item too; the backend has to cascade the same way.
      delete: (projectId, itemId) =>
        run(() => {
          find(projectId, itemId)
          db.delete(itemId)
        }),
    },
    content: {
      children: (projectId, itemId) => run(() => find(projectId, itemId).children),
      unassigned: (projectId, itemId) => run(() => unassignedNodes(find(projectId, itemId))),
      assets: (projectId, itemId) =>
        run(() =>
          find(projectId, itemId).assets.map(({ id, code, name, component, properties, damageScenarios, threatScenarios, maxRisk }): ItemAsset => ({
            id,
            code,
            name,
            component,
            properties,
            damageScenarios,
            threatScenarios,
            maxRisk,
          })),
        ),
      addAsset: (projectId, itemId, newAsset) =>
        run(() => {
          const entry = find(projectId, itemId)
          const codes = [...db.values()].flatMap((e) => e.assets.map((a) => Number(a.code.slice(3))))
          const code = `AS-${Math.max(0, ...codes) + 1}`
          // Same rule as the non-blank name of `asset` in backend/db/schema.sql.
          const name = newAsset.name.trim()
          if (!name) throw new ApiError(422, 'Name is required.')
          const asset: ItemAsset = { ...newAsset, name, component: '', id: crypto.randomUUID(), code, damageScenarios: 0, threatScenarios: 0, maxRisk: null }
          entry.assets.push({
            ...asset,
            description: null,
            identification_source: null,
            propertyDescriptions: Object.fromEntries(newAsset.properties.map((property) => [property, null])),
          })
          entry.children.push({ type: 'assets', id: asset.id, code, name: asset.name })
          return asset
        }),
      risks: (projectId, itemId) => run(() => find(projectId, itemId).risks),
      threatScenarios: (projectId, itemId) => run(() => find(projectId, itemId).threatScenarios.map(titleRef)),
      damageScenarios: (projectId, itemId) => run(() => find(projectId, itemId).damageScenarios.map(titleRef)),
      attackPaths: (projectId, itemId) => run(() => find(projectId, itemId).attackPaths.map(titleRef)),
      analysis: createMockAnalysis(db, threatService),
    },
    damageScenarios: {
      create: (projectId, body) =>
        run(() => {
          const entry = find(projectId, body.item_definition_id)
          for (const { asset_id, property } of body.asset_properties) {
            if (!entry.assets.some((asset) => asset.id === asset_id && asset.properties.includes(property))) {
              throw new ApiError(422, `Asset ${asset_id} of the item has no property ${property}.`)
            }
          }
          // Same rule as the UNIQUE constraint of `damage_scenario_asset_property` in backend/db/schema.sql.
          const pairs = new Set(body.asset_properties.map(({ asset_id, property }) => `${asset_id}:${property}`))
          if (pairs.size !== body.asset_properties.length) throw new ApiError(422, 'Each asset property can only be linked once.')
          const codes = [...db.values()].flatMap((e) => e.damageScenarios.map((ds) => Number(ds.code.slice(3))))
          const scenario: DamageScenario = {
            id: crypto.randomUUID(),
            item_definition_id: entry.item.id,
            code: `DS-${Math.max(0, ...codes) + 1}`,
            title: validateTitle(body.title)!,
            functionality_adverse_relation: null,
            road_user_harm_description: null,
          }
          entry.damageScenarios.push(scenario)
          entry.damageScenarioLinks.push(...body.asset_properties.map((link) => ({ ...link, damage_scenario_id: scenario.id })))
          // Below each linked asset in the tree, as a shared element can have several parents.
          for (const assetId of new Set(body.asset_properties.map((link) => link.asset_id))) {
            const asset = entry.assets.find((a) => a.id === assetId)!
            asset.damageScenarios = (asset.damageScenarios ?? 0) + 1
            const node = entry.children.find((child) => child.type === 'assets' && child.id === assetId)
            if (node) node.children = [...(node.children ?? []), { type: 'damage-scenarios', id: scenario.id, code: scenario.code, name: scenario.title }]
          }
          return scenario
        }),
      delete: (projectId, damageScenarioId) => run(() => {
        const { entry } = findDamageScenario(projectId, damageScenarioId)
        entry.damageScenarios = entry.damageScenarios.filter((row) => row.id !== damageScenarioId)
        entry.damageScenarioLinks = entry.damageScenarioLinks.filter((row) => row.damage_scenario_id !== damageScenarioId)
        entry.threatDamageLinks = entry.threatDamageLinks.filter((row) => row.damage_scenario_id !== damageScenarioId)
        entry.impactRatings = entry.impactRatings.filter((row) => row.damage_scenario_id !== damageScenarioId)
        entry.risks = entry.risks.map((group) => ({
          ...group, rows: group.rows.filter((row) => row.damageScenario?.id !== damageScenarioId),
        }))
        syncLinks(entry)
      }),
      get: (projectId, damageScenarioId) => run(() => findDamageScenario(projectId, damageScenarioId).scenario),
      update: (projectId, damageScenarioId, body) =>
        run(() => {
          const { entry, scenario } = findDamageScenario(projectId, damageScenarioId)
          const title = validateTitle(body.title)
          Object.assign(scenario, body, title === undefined ? {} : { title })
          renameNodes(entry.children, { type: 'damage-scenarios', id: scenario.id, name: scenario.title })
          return scenario
        }),
      impactRatings: (projectId, damageScenarioId) =>
        run(() => {
          const { entry, scenario } = findDamageScenario(projectId, damageScenarioId)
          return entry.impactRatings.filter((rating) => rating.damage_scenario_id === scenario.id)
        }),
      updateImpactRatings: (projectId, damageScenarioId, body) =>
        run(() => {
          const { entry, scenario } = findDamageScenario(projectId, damageScenarioId)
          validateImpactRatings(body)
          for (const rating of body) {
            const stored = entry.impactRatings.find(
              (r) => r.damage_scenario_id === scenario.id && r.impact_category === rating.impact_category,
            )
            if (stored) Object.assign(stored, rating)
            else entry.impactRatings.push({ ...rating, id: crypto.randomUUID(), damage_scenario_id: scenario.id })
          }
          return entry.impactRatings.filter((r) => r.damage_scenario_id === scenario.id)
        }),
      relations: (projectId, damageScenarioId) =>
        run(() => {
          const { entry, scenario } = findDamageScenario(projectId, damageScenarioId)
          return relationsOf(entry, scenario.id)
        }),
      linkAsset: (projectId, damageScenarioId, assetId, properties) =>
        run(() => {
          const { entry, scenario } = findDamageScenario(projectId, damageScenarioId)
          const asset = entry.assets.find((a) => a.id === assetId)
          // Scenarios and assets belong to one item, so assets of other items are not found.
          if (!asset) throw new ApiError(404, 'Asset not found.')
          validateAssetProperties(asset, properties)
          entry.damageScenarioLinks = entry.damageScenarioLinks.filter((link) => link.damage_scenario_id !== scenario.id || link.asset_id !== asset.id)
          entry.damageScenarioLinks.push(...properties.map((property) => ({ damage_scenario_id: scenario.id, asset_id: asset.id, property })))
          syncLinks(entry)
          return relationsOf(entry, scenario.id)
        }),
      addAssetLinks: (projectId, damageScenarioId, assetId, properties) =>
        run(() => {
          const { entry, scenario } = findDamageScenario(projectId, damageScenarioId)
          const asset = entry.assets.find((a) => a.id === assetId)
          if (!asset) throw new ApiError(404, 'Asset not found.')
          validateAssetProperties(asset, properties)
          const isLinked = (property: CiaProperty) => entry.damageScenarioLinks.some((link) =>
            link.damage_scenario_id === scenario.id && link.asset_id === asset.id && link.property === property)
          entry.damageScenarioLinks.push(...properties.filter((property) => !isLinked(property))
            .map((property) => ({ damage_scenario_id: scenario.id, asset_id: asset.id, property })))
          syncLinks(entry)
          return relationsOf(entry, scenario.id)
        }),
      unlinkAsset: (projectId, damageScenarioId, assetId) =>
        run(() => {
          const { entry, scenario } = findDamageScenario(projectId, damageScenarioId)
          const isLink = (link: StoredItem['damageScenarioLinks'][number]) => link.damage_scenario_id === scenario.id && link.asset_id === assetId
          if (!entry.damageScenarioLinks.some(isLink)) throw new ApiError(404, 'Link not found.')
          entry.damageScenarioLinks = entry.damageScenarioLinks.filter((link) => !isLink(link))
          syncLinks(entry)
          return relationsOf(entry, scenario.id)
        }),
      linkThreatScenario: (projectId, damageScenarioId, threatScenarioId) =>
        run(() => {
          const { entry, scenario } = findDamageScenario(projectId, damageScenarioId)
          if (!entry.threatScenarios.some((threat) => threat.id === threatScenarioId)) throw new ApiError(404, 'Threat scenario not found.')
          addThreatDamageLink(entry, threatScenarioId, scenario.id)
          return relationsOf(entry, scenario.id)
        }),
      unlinkThreatScenario: (projectId, damageScenarioId, threatScenarioId) =>
        run(() => {
          const { entry, scenario } = findDamageScenario(projectId, damageScenarioId)
          removeThreatDamageLink(entry, threatScenarioId, scenario.id)
          return relationsOf(entry, scenario.id)
        }),
    },
    assets: createMockAssetService(db),
    threatScenarios: threatService,
    attackPaths: createMockAttackPathService(db),
  }
}
