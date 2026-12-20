import type { CiaProperty } from '../../api/models/asset'
import type { ImpactCategory } from '../../api/models/damageScenario'
import type { EntityRef, EntityType } from '../../api/models/tree'
import type { ItemAnalysis } from '../../api/models/analysis'
import { IMPACT_CATEGORIES } from '../damage-scenarios/impactScale'
import { isTreatmentOpen, rateThreat, untargetedDamage } from '../risk-overview/riskOverview'
import { STAGES, type Step } from '../projects/stages'

const STEPS: readonly Step[] = [...STAGES.map(({ key }) => key), 'treatment']

/** Fields an item definition needs to be complete, marked * on its Definition tab. */
const DEFINITION_FIELDS = [
  { key: 'boundary', label: 'ui:boundary' },
  { key: 'functions', label: 'ui:functions' },
  { key: 'operational_environment', label: 'ui:operationalEnvironment' },
] as const

/** The work within the steps. */
export type Task = 'define' | 'addAsset' | 'declareProperties' | 'addDamage' | 'rateImpact' | 'addThreat' | 'addPath' | 'rateFeasibility' | 'decide'

/** An element the step is still missing for, or that needs a look although the step counts it as covered. */
export interface Finding {
  type: EntityType
  entity: EntityRef
  /** Tab of the element where the step is done. */
  tab: string
  /** What has to be done; undefined for a note. */
  task?: Task
  /** What exactly is missing, if the task alone does not say it. */
  detail?: { kind: 'INCOMPLETE'; fields: string[] } | { kind: 'UNRATED'; categories: ImpactCategory[] } | { kind: 'UNUSED_PROPERTIES'; properties: CiaProperty[] } | { kind: 'UNASSIGNED' } | { kind: 'UNTARGETED'; damageScenarios: EntityRef[] } | { kind: 'PARTLY_OPEN' }
}

/** Why a step cannot be judged yet: items are still loading, or could not be loaded. */
export type MissingItems = 'LOADING' | 'UNKNOWN'

export interface StepCoverage {
  step: Step
  /** What the step needs: an element for each one of the step before and its ratings; `covered` is how much of it is there. */
  total: number
  covered: number
  /** Elements that exist of the type the step adds; undefined for the treatment, which adds none. */
  elements?: number
  items: { item: EntityRef; gaps: Finding[]; hints: Finding[] }[]
  hints: number
  /** How much of the step is done, from 0 to 1; missing items count as not done. */
  share: number
  /**
   * Not started: nothing is done, not even partly, and an earlier step is open, so its gaps are not due yet.
   * Loading, or unknown if they failed: items are missing that decide between the others; a step with begun work is
   * open whatever they hold.
   */
  status: 'DONE' | 'OPEN' | 'NOT_STARTED' | MissingItems
}

type ItemStep = { total: number; elements?: number; gaps: Finding[]; hints?: Finding[] }

const finding = (task: Task, type: EntityType, tab: string) => (entity: EntityRef): Finding => ({ task, type, entity, tab })

const unassigned = (type: EntityType, elements: EntityRef[]): Finding[] =>
  elements.map((entity) => ({ type, entity, tab: 'relations', detail: { kind: 'UNASSIGNED' } }))

/** A step is covered once the elements of the step before lead on, e.g. an asset to a damage scenario, and what it adds is rated. */
function stepsOf({ item, definition, assets, damageScenarios, threatScenarios, attackPaths }: ItemAnalysis): Record<Step, ItemStep> {
  const missingFields = DEFINITION_FIELDS.filter(({ key }) => !definition[key]?.trim()).map(({ label }) => label)
  const propertiesWithDamage = (assetId: string) => damageScenarios.flatMap(({ causes }) => causes.filter((cause) => cause.assetId === assetId).map(({ property }) => property))
  const hasDamage = (asset: EntityRef) => propertiesWithDamage(asset.id).length > 0
  const atRisk = threatScenarios.flatMap((threat) => rateThreat(threat) ?? [])
  const linkedPaths = new Set(threatScenarios.flatMap(({ risks }) => risks.attackPaths.map((path) => path.id)))
  // A damage scenario is linked to the properties of an asset, so an asset without any has to get them first [RQ-15-02].
  const declared = assets.filter(({ properties }) => properties.length > 0)
  return {
    items: {
      total: 1,
      elements: 1,
      gaps: missingFields.length ? [{ task: 'define', type: 'items', entity: item, tab: '', detail: { kind: 'INCOMPLETE', fields: missingFields } }] : [],
    },
    assets: {
      total: 1 + assets.length,
      elements: assets.length,
      gaps: [
        ...(assets.length ? [] : [finding('addAsset', 'items', 'assets')(item)]),
        ...assets.filter((asset) => !declared.includes(asset)).map(finding('declareProperties', 'assets', '')),
      ],
    },
    damages: {
      total: declared.length + damageScenarios.length,
      elements: damageScenarios.length,
      gaps: [
        ...declared.filter((asset) => !hasDamage(asset)).map(finding('addDamage', 'assets', 'relations')),
        ...damageScenarios.flatMap((damage): Finding[] => {
          // Omitted categories are a justified decision [PM-15-07], so only those without any rating are open.
          const categories = IMPACT_CATEGORIES.map(({ value }) => value).filter((category) => !damage.impactRatings.some((rating) => rating.impact_category === category && rating.rating_value))
          return categories.length ? [{ task: 'rateImpact', type: 'damage-scenarios', entity: damage, tab: 'impact', detail: { kind: 'UNRATED', categories } }] : []
        }),
      ],
      hints: [
        ...assets.filter(hasDamage).flatMap((asset): Finding[] => {
          const properties = asset.properties.filter((property) => !propertiesWithDamage(asset.id).includes(property))
          return properties.length ? [{ type: 'assets', entity: asset, tab: 'relations', detail: { kind: 'UNUSED_PROPERTIES', properties } }] : []
        }),
        ...unassigned('damage-scenarios', damageScenarios.filter(({ causes }) => causes.length === 0)),
      ],
    },
    threats: {
      total: damageScenarios.length,
      elements: threatScenarios.length,
      gaps: damageScenarios.filter((damage) => damage.threatScenarioIds.length === 0).map(finding('addThreat', 'damage-scenarios', 'relations')),
      hints: [
        ...unassigned('threat-scenarios', threatScenarios.filter(({ risks }) => risks.damageScenarios.length === 0)),
        // The targets are chosen on the Definition tab.
        ...threatScenarios.flatMap((threat): Finding[] => {
          const damage = untargetedDamage(threat)
          return damage.length ? [{ type: 'threat-scenarios', entity: threat, tab: '', detail: { kind: 'UNTARGETED', damageScenarios: damage } }] : []
        }),
      ],
    },
    paths: {
      total: threatScenarios.length + attackPaths.length,
      elements: attackPaths.length,
      gaps: [
        ...threatScenarios.filter(({ risks }) => risks.attackPaths.length === 0).map(finding('addPath', 'threat-scenarios', 'relations')),
        ...attackPaths.filter((path) => !path.rated).map(finding('rateFeasibility', 'attack-paths', 'rating')),
      ],
      hints: unassigned('attack-paths', attackPaths.filter((path) => !linkedPaths.has(path.id))),
    },
    // Only a risk value can be treated. Until decisions can be made on the Treatment tab (#356), the entries lead to the risks.
    treatment: {
      total: atRisk.length,
      gaps: atRisk.filter(isTreatmentOpen).map(({ threat, treatment }): Finding => ({
        task: 'decide', type: 'threat-scenarios', entity: threat, tab: 'risks', ...(treatment.options.length > 0 && { detail: { kind: 'PARTLY_OPEN' } }),
      })),
    },
  }
}

/** A gap with part of the work done: some categories are rated, or some risk values have a decision. */
const isBegun = ({ detail }: Finding) =>
  detail?.kind === 'PARTLY_OPEN' || (detail?.kind === 'UNRATED' && detail.categories.length < IMPACT_CATEGORIES.length)

const sum = (numbers: number[]) => numbers.reduce((total, number) => total + number, 0)

/** How far each step is over all items of the project; `project` holds those of the `itemCount` items that are loaded, `missing` says why others are not. */
export function coverageOf(project: ItemAnalysis[], itemCount = project.length, missing: MissingItems = 'LOADING'): StepCoverage[] {
  const isPartial = project.length < itemCount
  const byItem = project.map((analysis) => ({ item: analysis.item, steps: stepsOf(analysis) }))
  let earlierOpen = false
  return STEPS.map((step) => {
    const needed = sum(byItem.map(({ steps }) => steps[step].total))
    // A project without items still needs the first one.
    const total = step === 'items' ? Math.max(1, needed) : needed
    const items = byItem.map(({ item, steps }) => ({ item, gaps: steps[step].gaps, hints: steps[step].hints ?? [] }))
    const covered = needed - sum(items.map(({ gaps }) => gaps.length))
    // Without any risk value there is nothing to treat, e.g. if all impacts are omitted.
    const done = covered === total && (total > 0 || (step === 'treatment' && !earlierOpen))
    const begun = covered > 0 || items.some(({ gaps }) => gaps.some(isBegun))
    const isOpen = begun && covered < needed
    const status = isPartial ? (isOpen ? 'OPEN' : missing) : done ? 'DONE' : !begun && (earlierOpen || total === 0) ? 'NOT_STARTED' : 'OPEN'
    earlierOpen ||= !done
    const elements = step === 'treatment' ? undefined : sum(byItem.map(({ steps }) => steps[step].elements ?? 0))
    const share = total > 0 ? (covered / total) * (isPartial ? project.length / itemCount : 1) : 0
    return { step, total, covered, share, elements, items: items.filter(({ gaps, hints }) => gaps.length + hints.length > 0), hints: sum(items.map(({ hints }) => hints.length)), status }
  })
}

const isMissing = ({ status }: StepCoverage) => status === 'LOADING' || status === 'UNKNOWN'

/** The step to work on next, the first with gaps; undefined if there is none or items are missing for an earlier step. */
export function nextStep(steps: StepCoverage[]): Step | undefined {
  const first = steps.find((step) => step.status === 'OPEN' || isMissing(step))
  return first?.status === 'OPEN' ? first.step : undefined
}

/** The step to show at first: the next one, then the first with hints. Stays at the first step until the next one is known. */
export function currentStep(steps: StepCoverage[]): Step {
  if (steps.some(isMissing)) return nextStep(steps) ?? steps[0].step
  return (steps.find(({ status }) => status === 'OPEN') ?? steps.find(({ hints }) => hints > 0) ?? steps[steps.length - 1]).step
}

/** Highest risk value of the project, null while nothing has one. */
export function highestRisk(project: ItemAnalysis[]): number | null {
  const risks = project.flatMap(({ threatScenarios }) => threatScenarios.flatMap((threat) => rateThreat(threat)?.risk ?? []))
  return risks.length ? Math.max(...risks) : null
}
