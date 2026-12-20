import type { AttackFeasibility, AttackFeasibilityRating } from '../../../api/models/attackPath'
import type { CiaProperty } from '../../../api/models/asset'
import type { ImpactCategory } from '../../../api/models/damageScenario'
import type { TreatmentOption } from '../../../api/models/threatScenario'
import { RISK_MATRIX, type RatedImpact } from '../../../api/riskMatrix'
import { decideRisks } from '../mockThreatScenarios'
import { syncLinks, type StoredItem } from '../mockStore'
import { exampleProject } from './headlamp'

// MOCK DATA: second item of the example project, with threat scenarios across the whole risk matrix, so the risk
// overview of the project has something to show. Only the browser tests load it by default; most tests run on the headlamp item alone.

const itemId = 'i-02'

const assets: [id: string, code: string, name: string, properties: CiaProperty[]][] = [
  ['a-05', 'AS-5', 'Firmware update package', ['I', 'A']],
  ['a-06', 'AS-6', 'Location data', ['C', 'I']],
  ['a-07', 'AS-7', 'Remote unlock command', ['I', 'A']],
]

const damages: [id: string, code: string, title: string, asset: string, property: CiaProperty, impacts: Partial<Record<ImpactCategory, RatedImpact>>][] = [
  ['ds-02', 'DS-2', 'Manipulated firmware disables the headlamps while driving', 'a-05', 'I', { SAFETY: 'SEVERE', OPERATIONAL: 'MAJOR' }],
  ['ds-03', 'DS-3', 'Movement profile of the driver is disclosed', 'a-06', 'C', { PRIVACY: 'MAJOR' }],
  ['ds-04', 'DS-4', 'Vehicle is unlocked and stolen', 'a-07', 'I', { FINANCIAL: 'MAJOR', SAFETY: 'NEGLIGIBLE' }],
  ['ds-05', 'DS-5', 'Remote functions are unavailable', 'a-07', 'A', { OPERATIONAL: 'MODERATE' }],
  ['ds-06', 'DS-6', 'Failed update sends the vehicle to the workshop', 'a-05', 'A', { OPERATIONAL: 'MODERATE', FINANCIAL: 'NEGLIGIBLE' }],
]

const categories: ImpactCategory[] = ['SAFETY', 'FINANCIAL', 'OPERATIONAL', 'PRIVACY']

/** Categories that still have to be rated; all others without a rating are omitted. */
const openCategories: Record<string, ImpactCategory[]> = { 'ds-05': ['FINANCIAL'] }

/** A threat scenario per row with its damage scenario and, once analysed, its attack path and treatment. */
const threats: [number: number, title: string, damage: string, path?: [number: number, title: string, feasibility: AttackFeasibility], treatment?: TreatmentOption][] = [
  [4, 'Manipulated firmware update', 'ds-02', [4, 'Unsigned update image via the USB port', 'HIGH']],
  [5, 'Rollback to a vulnerable firmware version', 'ds-02', [5, 'Replayed older update image', 'MEDIUM'], 'REDUCING'],
  [6, 'Forged unlock command', 'ds-04', [6, 'Phished account of the remote app', 'HIGH'], 'REDUCING'],
  [7, 'Location data read from the fleet backend', 'ds-03', [7, 'Unprotected interface of the fleet backend', 'MEDIUM']],
  [8, 'Location data read from a removed unit', 'ds-03', [8, 'Memory readout of a removed telematics unit', 'VERY_LOW'], 'RETAINING'],
  [9, 'Jammed cellular connection', 'ds-05', [9, 'Cellular jammer near the vehicle', 'HIGH'], 'RETAINING'],
  [10, 'Interrupted update download', 'ds-06', [10, 'Update server flooded with requests', 'LOW'], 'RETAINING'],
  [11, 'Firmware signed with an extracted key', 'ds-02', [11, 'Signing key extracted from a telematics unit', 'LOW']],
  [12, 'Replayed unlock command', 'ds-04'],
]

const partialPath = 11
/** Attack path without a rating yet, next to the rated one of its threat scenario. */
const unratedPath = { threat: 'ts-10', number: 12, title: 'Cut power supply during the download' }

type Scores = Pick<AttackFeasibilityRating, 'ap_elapsed_time' | 'ap_specialist_expertise' | 'ap_knowledge_of_item' | 'ap_window_of_opportunity' | 'ap_equipment' | 'ap_total_score'>

/** Attack potential that results in each feasibility. */
const scores: Record<AttackFeasibility, Scores> = {
  HIGH: { ap_elapsed_time: 1, ap_specialist_expertise: 3, ap_knowledge_of_item: 0, ap_window_of_opportunity: 1, ap_equipment: 4, ap_total_score: 9 },
  MEDIUM: { ap_elapsed_time: 4, ap_specialist_expertise: 6, ap_knowledge_of_item: 3, ap_window_of_opportunity: 1, ap_equipment: 0, ap_total_score: 14 },
  LOW: { ap_elapsed_time: 4, ap_specialist_expertise: 6, ap_knowledge_of_item: 7, ap_window_of_opportunity: 4, ap_equipment: 0, ap_total_score: 21 },
  VERY_LOW: { ap_elapsed_time: 4, ap_specialist_expertise: 8, ap_knowledge_of_item: 7, ap_window_of_opportunity: 10, ap_equipment: 4, ap_total_score: 33 },
}

const pad = (number: number) => String(number).padStart(2, '0')
const threatId = (number: number) => `ts-${pad(number)}`
const pathId = (number: number) => `ap-${pad(number)}`
const highestRisk = (damageId: string, feasibility: AttackFeasibility) =>
  Math.max(...Object.values(damages.find(([id]) => id === damageId)![5]).map((impact) => RISK_MATRIX[impact][feasibility]))

/** Fresh copy of the item with everything below it. */
export function telematicsItem(): StoredItem {
  const paths = threats.flatMap(([number, , damage, path]) => (path ? [{ threat: threatId(number), damage, number: path[0], title: path[1], feasibility: path[2] }] : []))
  const entry: StoredItem = {
    item: {
      id: itemId,
      tara_project_id: exampleProject.id,
      display_id: 'IT-2',
      version: 1,
      name: 'Telematics unit',
      scope_type: 'ITEM',
      lifecycle_phase: 'Concept',
      item_definition_wp_09_01: null,
      cybersecurity_specs_wp_10_01: null,
      architectural_design: null,
      boundary: 'Telematics unit incl. cellular modem and update client. The fleet backend and the remote app are outside the boundary.',
      functions: 'Updates over the air, remote unlock and location services.',
      operational_environment: 'Passenger car with a permanent cellular connection to the fleet backend.',
      created_at: '2026-10-02T08:00:00Z',
    },
    children: assets.map(([id, code, name]) => ({ type: 'assets', id, code, name })),
    assets: assets.map(([id, code, name, properties]) => ({
      id,
      code,
      name,
      properties,
      component: 'Telematics unit',
      damageScenarios: 0,
      threatScenarios: 0,
      maxRisk: Math.max(...paths.filter(({ damage }) => damages.some(([ds, , , asset]) => ds === damage && asset === id)).map(({ damage, feasibility }) => highestRisk(damage, feasibility))),
      description: null,
      identification_source: 'ITEM_DEF',
      propertyDescriptions: Object.fromEntries(properties.map((property) => [property, null])),
    })),
    // Risk rows of the relation graph.
    risks: assets.map(([id, code, name, properties]) => ({
      asset: { id, code, name, properties },
      rows: paths.flatMap(({ threat, damage, number, feasibility }) => {
        const [ds, dsCode, dsTitle, asset, property] = damages.find(([damageId]) => damageId === damage)!
        if (asset !== id) return []
        const [tsNumber, tsTitle] = threats.find(([n]) => threatId(n) === threat)!
        return [{
          property,
          damageScenario: { id: ds, code: dsCode, name: dsTitle, impact: '' },
          threatScenario: { id: threat, code: `TS-${tsNumber}`, name: tsTitle },
          relation: 'targeted' as const,
          feasibility: { rating: feasibility, attackPath: `AP-${number}` },
          risk: highestRisk(damage, feasibility),
          treatment: null,
        }]
      }),
    })),
    damageScenarios: damages.map(([id, code, title]) => ({ id, item_definition_id: itemId, code, title, functionality_adverse_relation: null, road_user_harm_description: null })),
    damageScenarioLinks: damages.map(([id, , , asset, property]) => ({ damage_scenario_id: id, asset_id: asset, property })),
    impactRatings: damages.flatMap(([id, , , , , impacts]) =>
      categories.filter((category) => !openCategories[id]?.includes(category)).map((category) => ({
        id: `ir-${id}-${category.toLowerCase()}`,
        damage_scenario_id: id,
        impact_category: category,
        rating_value: impacts[category] ?? 'OMITTED' as const,
        is_omitted_by_pm_15_07: !impacts[category],
        omission_or_rating_rationale: impacts[category] ? null : 'Less critical than the rated categories.',
        reused_from_functional_safety: false,
      })),
    ),
    threatScenarios: threats.map(([number, title]) => ({
      id: threatId(number), item_definition_id: itemId, code: `TS-${number}`, title, cause_of_compromise: null, elicitation_method: 'STRIDE', technical_notes: null,
    })),
    threatDamageLinks: threats.map(([number, , damage]) => ({ threat_scenario_id: threatId(number), damage_scenario_id: damage })),
    threatTargets: threats.map(([number, , damage]) => {
      const [, , , asset, property] = damages.find(([id]) => id === damage)!
      return { threat_scenario_id: threatId(number), asset_id: asset, property }
    }),
    attackPaths: [...paths, unratedPath].map(({ number, title }) => ({
      id: pathId(number), item_definition_id: itemId, code: `AP-${number}`, title, analysis_approach: 'TOP_DOWN', is_partial_early_stage: number === partialPath, attack_steps_and_weaknesses: [],
    })),
    threatAttackPathLinks: [...paths, unratedPath].map(({ threat, number }) => ({ threat_scenario_id: threat, attack_path_id: pathId(number) })),
    attackFeasibilityRatings: paths.map(({ number, feasibility }) => ({
      id: `afr-${pad(number)}`, attack_path_id: pathId(number), ...scores[feasibility], feasibility_rating: feasibility, rationale: null,
    })),
    riskValues: [],
    treatmentDecisions: [],
  }
  for (const [number, , , , option] of threats) if (option) decideRisks(entry, threatId(number), option)
  syncLinks(entry)
  return entry
}
