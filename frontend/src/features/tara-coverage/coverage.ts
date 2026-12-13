import type { CiaProperty } from '../../api/models/asset'
import type { ImpactCategory } from '../../api/models/damageScenario'
import type { EntityRef, EntityType } from '../../api/models/tree'
import type { ItemAnalysis } from '../../api/queries/coverage'
import { IMPACT_CATEGORIES } from '../damage-scenarios/impactScale'
import { rateThreat } from '../risk-overview/riskOverview'

/** The steps of a TARA in their order. Each is done for all items before the next one starts. */
export const STEPS = ['assets', 'damageScenarios', 'impact', 'threatScenarios', 'attackPaths', 'feasibility', 'treatment'] as const
export type Step = (typeof STEPS)[number]

/** An element the step is still missing for, or that needs a look although the step counts it as covered. */
export interface Finding {
  type: EntityType
  entity: EntityRef
  /** Tab of the element where the step is done. */
  tab: string
  /** What exactly is missing, if the step alone does not say it. */
  detail?: { kind: 'UNRATED'; categories: ImpactCategory[] } | { kind: 'UNUSED_PROPERTIES'; properties: CiaProperty[] } | { kind: 'UNASSIGNED' }
}

export interface StepCoverage {
  step: Step
  /** Elements the step needs something for, and how many of them have it. */
  total: number
  covered: number
  items: { item: EntityRef; gaps: Finding[]; hints: Finding[] }[]
  hints: number
  /** Not started: nothing is done and an earlier step is open, so its gaps are not due yet. */
  status: 'DONE' | 'OPEN' | 'NOT_STARTED'
}

type ItemStep = { total: number; gaps: Finding[]; hints?: Finding[] }

const finding = (type: EntityType, tab: string) => (entity: EntityRef): Finding => ({ type, entity, tab })

const unassigned = (type: EntityType, elements: EntityRef[]): Finding[] =>
  elements.map((entity) => ({ type, entity, tab: 'relations', detail: { kind: 'UNASSIGNED' } }))

/** A step is covered once the elements of the step before lead on: an asset to a damage scenario, a threat scenario to an attack path. */
function stepsOf({ item, assets, damageScenarios, threatScenarios, attackPaths }: ItemAnalysis): Record<Step, ItemStep> {
  const propertiesWithDamage = (assetId: string) => damageScenarios.flatMap(({ causes }) => causes.filter((cause) => cause.assetId === assetId).map(({ property }) => property))
  const hasDamage = (asset: EntityRef) => propertiesWithDamage(asset.id).length > 0
  const linkedPaths = new Set(threatScenarios.flatMap(({ risks }) => risks.attackPaths.map((path) => path.id)))
  const atRisk = threatScenarios.filter((threat) => rateThreat(threat, threat.risks, threat.treatment) !== null)
  return {
    assets: { total: 1, gaps: assets.length ? [] : [finding('items', 'assets')(item)] },
    damageScenarios: {
      total: assets.length,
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
      gaps: damageScenarios.filter((damage) => damage.threatScenarios.length === 0).map(finding('damage-scenarios', 'relations')),
      hints: unassigned('threat-scenarios', threatScenarios.filter(({ risks }) => risks.damageScenarios.length === 0)),
    },
    attackPaths: {
      total: threatScenarios.length,
      gaps: threatScenarios.filter(({ risks }) => risks.attackPaths.length === 0).map(finding('threat-scenarios', 'relations')),
      hints: unassigned('attack-paths', attackPaths.filter((path) => !linkedPaths.has(path.id))),
    },
    feasibility: { total: attackPaths.length, gaps: attackPaths.filter((path) => !path.rated).map(finding('attack-paths', 'rating')) },
    // Only a risk value can be treated.
    treatment: { total: atRisk.length, gaps: atRisk.filter(({ treatment }) => treatment.length === 0).map(finding('threat-scenarios', 'treatment')) },
  }
}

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
    const status = done ? 'DONE' : covered === 0 && (earlierOpen || total === 0) ? 'NOT_STARTED' : 'OPEN'
    earlierOpen ||= !done
    return { step, total, covered, items: items.filter(({ gaps, hints }) => gaps.length + hints.length > 0), hints: sum(items.map(({ hints }) => hints.length)), status }
  })
}

/** The step to work on: the first with gaps, then the first with hints. */
export function currentStep(steps: StepCoverage[]): Step {
  return (steps.find(({ status }) => status === 'OPEN') ?? steps.find(({ hints }) => hints > 0) ?? steps[steps.length - 1]).step
}
