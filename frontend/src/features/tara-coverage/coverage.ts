import type { CiaProperty } from '../../api/models/asset'
import type { ImpactCategory } from '../../api/models/damageScenario'
import type { EntityRef, EntityType } from '../../api/models/tree'
import type { ItemAnalysis } from '../../api/models/analysis'
import { IMPACT_CATEGORIES } from '../damage-scenarios/impactScale'
import { isTreatmentOpen, rateThreat, untargetedDamage } from '../risk-overview/riskOverview'

/** The steps of a TARA in their order. Each is done for all items before the next one starts. */
export const STEPS = ['items', 'assets', 'damageScenarios', 'impact', 'threatScenarios', 'attackPaths', 'feasibility', 'treatment'] as const
export type Step = (typeof STEPS)[number]

/** Fields an item definition needs to be complete, marked * on its Definition tab. */
const DEFINITION_FIELDS = [
  { key: 'boundary', label: 'ui:boundary' },
  { key: 'functions', label: 'ui:functions' },
  { key: 'operational_environment', label: 'ui:operationalEnvironment' },
] as const

/** An element the step is still missing for, or that needs a look although the step counts it as covered. */
export interface Finding {
  type: EntityType
  entity: EntityRef
  /** Tab of the element where the step is done. */
  tab: string
  /** What exactly is missing, if the step alone does not say it. */
  detail?: { kind: 'INCOMPLETE'; fields: string[] } | { kind: 'UNRATED'; categories: ImpactCategory[] } | { kind: 'UNUSED_PROPERTIES'; properties: CiaProperty[] } | { kind: 'UNASSIGNED' } | { kind: 'UNTARGETED'; damageScenarios: EntityRef[] } | { kind: 'PARTLY_OPEN' }
}

export interface StepCoverage {
  step: Step
  /** Elements the step needs something for, and how many of them have it. */
  total: number
  covered: number
  /** Elements that exist of the type the step adds; undefined for ratings and decisions. */
  elements?: number
  items: { item: EntityRef; gaps: Finding[]; hints: Finding[] }[]
  hints: number
  /** Not started: nothing is done, not even partly, and an earlier step is open, so its gaps are not due yet. */
  status: 'DONE' | 'OPEN' | 'NOT_STARTED'
}

type ItemStep = { total: number; elements?: number; gaps: Finding[]; hints?: Finding[] }

const finding = (type: EntityType, tab: string) => (entity: EntityRef): Finding => ({ type, entity, tab })

const unassigned = (type: EntityType, elements: EntityRef[]): Finding[] =>
  elements.map((entity) => ({ type, entity, tab: 'relations', detail: { kind: 'UNASSIGNED' } }))

/** A step is covered once the elements of the step before lead on: an asset to a damage scenario, a threat scenario to an attack path. */
function stepsOf({ item, definition, assets, damageScenarios, threatScenarios, attackPaths }: ItemAnalysis): Record<Step, ItemStep> {
  const missingFields = DEFINITION_FIELDS.filter(({ key }) => !definition[key]?.trim()).map(({ label }) => label)
  const propertiesWithDamage = (assetId: string) => damageScenarios.flatMap(({ causes }) => causes.filter((cause) => cause.assetId === assetId).map(({ property }) => property))
  const hasDamage = (asset: EntityRef) => propertiesWithDamage(asset.id).length > 0
  const linkedPaths = new Set(threatScenarios.flatMap(({ risks }) => risks.attackPaths.map((path) => path.id)))
  const atRisk = threatScenarios.flatMap((threat) => rateThreat(threat) ?? [])
  return {
    items: {
      total: 1,
      elements: 1,
      gaps: missingFields.length ? [{ type: 'items', entity: item, tab: '', detail: { kind: 'INCOMPLETE', fields: missingFields } }] : [],
    },
    assets: { total: 1, elements: assets.length, gaps: assets.length ? [] : [finding('items', 'assets')(item)] },
    damageScenarios: {
      total: assets.length,
      elements: damageScenarios.length,
      gaps: assets.filter((asset) => !hasDamage(asset)).map(finding('assets', 'relations')),
      hints: [
        ...assets.filter(hasDamage).flatMap((asset): Finding[] => {
          const properties = asset.properties.filter((property) => !propertiesWithDamage(asset.id).includes(property))
          return properties.length ? [{ type: 'assets', entity: asset, tab: 'relations', detail: { kind: 'UNUSED_PROPERTIES', properties } }] : []
        }),
        ...unassigned('damage-scenarios', damageScenarios.filter(({ causes }) => causes.length === 0)),
      ],
    },
    impact: {
      total: damageScenarios.length,
      gaps: damageScenarios.flatMap((damage): Finding[] => {
        // Omitted categories are a justified decision [PM-15-07], so only those without any rating are open.
        const categories = IMPACT_CATEGORIES.map(({ value }) => value).filter((category) => !damage.impactRatings.some((rating) => rating.impact_category === category && rating.rating_value))
        return categories.length ? [{ type: 'damage-scenarios', entity: damage, tab: 'impact', detail: { kind: 'UNRATED', categories } }] : []
      }),
    },
    threatScenarios: {
      total: damageScenarios.length,
      elements: threatScenarios.length,
      gaps: damageScenarios.filter((damage) => damage.threatScenarioIds.length === 0).map(finding('damage-scenarios', 'relations')),
      hints: [
        ...unassigned('threat-scenarios', threatScenarios.filter(({ risks }) => risks.damageScenarios.length === 0)),
        // The targets are chosen on the Definition tab.
        ...threatScenarios.flatMap((threat): Finding[] => {
          const damage = untargetedDamage(threat)
          return damage.length ? [{ type: 'threat-scenarios', entity: threat, tab: '', detail: { kind: 'UNTARGETED', damageScenarios: damage } }] : []
        }),
      ],
    },
    attackPaths: {
      total: threatScenarios.length,
      elements: attackPaths.length,
      gaps: threatScenarios.filter(({ risks }) => risks.attackPaths.length === 0).map(finding('threat-scenarios', 'relations')),
      hints: unassigned('attack-paths', attackPaths.filter((path) => !linkedPaths.has(path.id))),
    },
    feasibility: { total: attackPaths.length, gaps: attackPaths.filter((path) => !path.rated).map(finding('attack-paths', 'rating')) },
    // Only a risk value can be treated.
    treatment: {
      total: atRisk.length,
      gaps: atRisk.filter(isTreatmentOpen).map(({ threat, treatment }): Finding => ({
        type: 'threat-scenarios', entity: threat, tab: 'treatment', ...(treatment.options.length > 0 && { detail: { kind: 'PARTLY_OPEN' } }),
      })),
    },
  }
}

/** A gap with part of the work done: some categories are rated, or some risk values have a decision. */
const isBegun = ({ detail }: Finding) =>
  detail?.kind === 'PARTLY_OPEN' || (detail?.kind === 'UNRATED' && detail.categories.length < IMPACT_CATEGORIES.length)

const sum = (numbers: number[]) => numbers.reduce((total, number) => total + number, 0)

/** How far each step is over all items of the project. */
export function coverageOf(project: ItemAnalysis[]): StepCoverage[] {
  const byItem = project.map((analysis) => ({ item: analysis.item, steps: stepsOf(analysis) }))
  let earlierOpen = false
  return STEPS.map((step) => {
    const total = sum(byItem.map(({ steps }) => steps[step].total))
    const items = byItem.map(({ item, steps }) => ({ item, gaps: steps[step].gaps, hints: steps[step].hints ?? [] }))
    const covered = total - sum(items.map(({ gaps }) => gaps.length))
    const done = total > 0 && covered === total
    const begun = covered > 0 || items.some(({ gaps }) => gaps.some(isBegun))
    const status = done ? 'DONE' : !begun && (earlierOpen || total === 0) ? 'NOT_STARTED' : 'OPEN'
    earlierOpen ||= !done
    const elements = byItem.some(({ steps }) => steps[step].elements !== undefined) ? sum(byItem.map(({ steps }) => steps[step].elements ?? 0)) : undefined
    return { step, total, covered, elements, items: items.filter(({ gaps, hints }) => gaps.length + hints.length > 0), hints: sum(items.map(({ hints }) => hints.length)), status }
  })
}

/** The step to work on: the first with gaps, then the first with hints. */
export function currentStep(steps: StepCoverage[]): Step {
  return (steps.find(({ status }) => status === 'OPEN') ?? steps.find(({ hints }) => hints > 0) ?? steps[steps.length - 1]).step
}

/** Highest risk value of the project, null while nothing has one. */
export function highestRisk(project: ItemAnalysis[]): number | null {
  const risks = project.flatMap(({ threatScenarios }) => threatScenarios.flatMap((threat) => rateThreat(threat)?.risk ?? []))
  return risks.length ? Math.max(...risks) : null
}
