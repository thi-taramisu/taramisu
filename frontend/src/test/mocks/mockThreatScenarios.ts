import { ApiError } from '../../api/errors'
import type { AttackFeasibility } from '../../api/models/attackPath'
import type { RiskValue, ThreatScenario, ThreatScenarioRelations, ThreatScenarioRisks, TreatmentDecision, TreatmentDecisionBody, TreatmentOption } from '../../api/models/threatScenario'
import { FEASIBILITY_ORDER, RISK_MATRIX } from '../../api/riskMatrix'
import type { ThreatScenarioService } from '../../api/services/threatScenarios'
import {
  addThreatAttackPathLink,
  addThreatDamageLink,
  findItem,
  isThreatCause,
  nextCode,
  removeThreatAttackPathLink,
  removeThreatDamageLink,
  renameNodes,
  run,
  syncLinks,
  titleRef,
  validateLinkIds,
  validateTitle,
  type StoredItem,
} from './mockStore'

function relationsOf(entry: StoredItem, threatScenarioId: string): ThreatScenarioRelations {
  return {
    damageScenarios: entry.damageScenarios
      .filter((ds) => entry.threatDamageLinks.some((link) => link.threat_scenario_id === threatScenarioId && link.damage_scenario_id === ds.id))
      .map((ds) => ({
        ...titleRef(ds),
        causes: entry.damageScenarioLinks
          .filter((link) => link.damage_scenario_id === ds.id)
          .flatMap((link) => {
            const asset = entry.assets.find((a) => a.id === link.asset_id)
            return asset ? [{ asset: { id: asset.id, code: asset.code, name: asset.name }, property: link.property }] : []
          }),
      })),
    attackPaths: entry.attackPaths
      .filter((path) => entry.threatAttackPathLinks.some((link) => link.threat_scenario_id === threatScenarioId && link.attack_path_id === path.id))
      .map(titleRef),
    targets: entry.threatTargets
      .filter((target) => target.threat_scenario_id === threatScenarioId)
      .map((target) => ({ assetId: target.asset_id, property: target.property })),
  }
}

/** The most feasible rated attack path decides the feasibility of the threat scenario (15.8.2 NOTE 2); the first one on a tie. */
function aggregateFeasibility(attackPaths: ThreatScenarioRisks['attackPaths']): ThreatScenarioRisks['feasibility'] {
  let aggregated: ThreatScenarioRisks['feasibility'] = null
  for (const { id, feasibility } of attackPaths) {
    if (feasibility && (!aggregated || FEASIBILITY_ORDER.indexOf(feasibility) > FEASIBILITY_ORDER.indexOf(aggregated.rating))) {
      aggregated = { rating: feasibility, attackPathId: id }
    }
  }
  return aggregated
}

/**
 * One risk value per rated impact rating of the linked damage scenarios, looked up in the risk matrix [RQ-15-15].
 * The backend would recalculate on rating changes; the mock does it on read and keeps the ids of the stored values.
 */
function updateRiskValues(
  entry: StoredItem,
  threatScenarioId: string,
  damageScenarios: ThreatScenarioRisks['damageScenarios'],
  feasibility: AttackFeasibility | undefined,
): RiskValue[] {
  const values = damageScenarios.flatMap(({ impactRatings }) =>
    impactRatings.flatMap(({ id, rating_value }) => {
      if (!feasibility || !rating_value || rating_value === 'OMITTED') return []
      const stored = entry.riskValues.find((value) => value.threat_scenario_id === threatScenarioId && value.impact_rating_id === id)
      const riskScore = RISK_MATRIX[rating_value][feasibility]
      // Like the backend: only a changed score raises the version.
      const version = !stored ? 1 : stored.risk_score === riskScore ? stored.version : stored.version + 1
      return [
        {
          id: stored?.id ?? crypto.randomUUID(),
          threat_scenario_id: threatScenarioId,
          impact_rating_id: id,
          risk_score: riskScore,
          determination_method: 'RISK_MATRIX' as const,
          version,
        },
      ]
    }),
  )
  entry.riskValues = [...entry.riskValues.filter((value) => value.threat_scenario_id !== threatScenarioId), ...values]
  // Like the backend: a decision stays when its risk value disappears, and only loses the reference.
  for (const decision of entry.treatmentDecisions) {
    if (decision.threat_scenario_id === threatScenarioId && decision.risk_value_id && !values.some(({ id }) => id === decision.risk_value_id)) {
      Object.assign(decision, { risk_value_id: null, version: decision.version + 1 })
    }
  }
  return values
}

export function threatRisks(entry: StoredItem, threatId: string): ThreatScenarioRisks {
  const relations = relationsOf(entry, threatId)
  const damageScenarios = relations.damageScenarios.map(({ id, code, name, causes }) => ({
    id,
    code,
    name,
    targetedCauses: causes.filter((cause) => relations.targets.some((target) => target.assetId === cause.asset.id && target.property === cause.property)),
    impactRatings: entry.impactRatings
      .filter((rating) => rating.damage_scenario_id === id)
      .map(({ id: ratingId, impact_category, rating_value }) => ({ id: ratingId, impact_category, rating_value })),
  }))
  const attackPaths = relations.attackPaths.map((path) => ({
    ...path,
    feasibility: entry.attackFeasibilityRatings.find((rating) => rating.attack_path_id === path.id)?.feasibility_rating ?? null,
    isPartial: entry.attackPaths.find((ap) => ap.id === path.id)?.is_partial_early_stage ?? false,
  }))
  const feasibility = aggregateFeasibility(attackPaths)
  const riskValues = updateRiskValues(entry, threatId, damageScenarios, feasibility?.rating)
  return { damageScenarios, attackPaths, feasibility, riskValues }
}

/** Seeds a decision with the option for every risk value that the threat scenario has. */
export function decideRisks(entry: StoredItem, threatId: string, option: TreatmentOption) {
  for (const { id } of threatRisks(entry, threatId).riskValues) {
    entry.treatmentDecisions.push({
      id: `td-${id}`, threat_scenario_id: threatId, risk_value_id: id, treatment_option: option, version: 1,
      is_cybersecurity_claim: option === 'SHARING' || option === 'RETAINING',
    })
  }
}

function validateDecision({ treatment_option, is_cybersecurity_claim }: TreatmentDecisionBody) {
  if ((treatment_option === 'SHARING' || treatment_option === 'RETAINING') && !is_cybersecurity_claim) {
    throw new ApiError(422, 'Sharing and retaining require a cybersecurity claim.')
  }
}

/** MOCK: threat scenario service on the stored data of the in-memory item API. */
export function createMockThreatScenarioService(db: Map<string, StoredItem>): ThreatScenarioService {
  function findThreatScenario(projectId: string, threatScenarioId: string) {
    for (const entry of db.values()) {
      const scenario = entry.threatScenarios.find((ts) => ts.id === threatScenarioId)
      if (scenario && entry.item.tara_project_id === projectId) return { entry, scenario }
    }
    throw new ApiError(404, 'Threat scenario not found.')
  }

  function findDecision(projectId: string, { id, threat_scenario_id, version }: TreatmentDecision) {
    const { entry } = findThreatScenario(projectId, threat_scenario_id)
    const decision = entry.treatmentDecisions.find((stored) => stored.id === id)
    if (!decision) throw new ApiError(404, 'Treatment decision not found.')
    if (decision.version !== version) throw new ApiError(412, 'The treatment decision was changed.')
    return { entry, decision }
  }

  return {
    create: (projectId, body) =>
      run(() => {
        const entry = findItem(db, projectId, body.item_definition_id)
        const title = validateTitle(body.title)!
        validateLinkIds(body.damage_scenario_ids, entry.damageScenarios, 'Damage scenario')
        const scenario: ThreatScenario = {
          id: crypto.randomUUID(),
          item_definition_id: entry.item.id,
          code: nextCode('TS', [...db.values()].flatMap((e) => e.threatScenarios.map((ts) => ts.code))),
          title,
          cause_of_compromise: null,
          elicitation_method: null,
          technical_notes: null,
        }
        entry.threatScenarios.push(scenario)
        entry.threatDamageLinks.push(...body.damage_scenario_ids.map((id) => ({ threat_scenario_id: scenario.id, damage_scenario_id: id })))
        // Shows the new threat scenario below each linked damage scenario in the tree.
        syncLinks(entry)
        return scenario
      }),
    get: (projectId, threatScenarioId) => run(() => findThreatScenario(projectId, threatScenarioId).scenario),
    update: (projectId, threatScenarioId, body) =>
      run(() => {
        const { entry, scenario } = findThreatScenario(projectId, threatScenarioId)
        const title = validateTitle(body.title)
        Object.assign(scenario, body, title === undefined ? {} : { title })
        renameNodes(entry.children, { type: 'threat-scenarios', id: scenario.id, name: scenario.title })
        return scenario
      }),
    delete: (projectId, threatScenarioId) =>
      run(() => {
        const { entry, scenario } = findThreatScenario(projectId, threatScenarioId)
        const other = (link: { threat_scenario_id: string }) => link.threat_scenario_id !== scenario.id
        entry.threatScenarios = entry.threatScenarios.filter((ts) => ts.id !== scenario.id)
        entry.threatDamageLinks = entry.threatDamageLinks.filter(other)
        entry.threatAttackPathLinks = entry.threatAttackPathLinks.filter(other)
        entry.threatTargets = entry.threatTargets.filter(other)
        entry.riskValues = entry.riskValues.filter(other)
        entry.treatmentDecisions = entry.treatmentDecisions.filter(other)
        entry.risks = entry.risks.map((group) => ({ ...group, rows: group.rows.filter((row) => row.threatScenario.id !== scenario.id) }))
        // Removes the threat scenario below its damage scenarios in the tree.
        syncLinks(entry)
      }),
    relations: (projectId, threatScenarioId) =>
      run(() => {
        const { entry, scenario } = findThreatScenario(projectId, threatScenarioId)
        return relationsOf(entry, scenario.id)
      }),
    risks: (projectId, threatScenarioId) =>
      run((): ThreatScenarioRisks => {
        const { entry, scenario } = findThreatScenario(projectId, threatScenarioId)
        return threatRisks(entry, scenario.id)
      }),
    linkDamageScenario: (projectId, threatScenarioId, damageScenarioId) =>
      run(() => {
        const { entry, scenario } = findThreatScenario(projectId, threatScenarioId)
        if (!entry.damageScenarios.some((ds) => ds.id === damageScenarioId)) throw new ApiError(404, 'Damage scenario not found.')
        addThreatDamageLink(entry, scenario.id, damageScenarioId)
        return relationsOf(entry, scenario.id)
      }),
    unlinkDamageScenario: (projectId, threatScenarioId, damageScenarioId) =>
      run(() => {
        const { entry, scenario } = findThreatScenario(projectId, threatScenarioId)
        removeThreatDamageLink(entry, scenario.id, damageScenarioId)
        return relationsOf(entry, scenario.id)
      }),
    linkAttackPath: (projectId, threatScenarioId, attackPathId) =>
      run(() => {
        const { entry, scenario } = findThreatScenario(projectId, threatScenarioId)
        if (!entry.attackPaths.some((path) => path.id === attackPathId)) throw new ApiError(404, 'Attack path not found.')
        addThreatAttackPathLink(entry, scenario.id, attackPathId)
        return relationsOf(entry, scenario.id)
      }),
    unlinkAttackPath: (projectId, threatScenarioId, attackPathId) =>
      run(() => {
        const { entry, scenario } = findThreatScenario(projectId, threatScenarioId)
        removeThreatAttackPathLink(entry, scenario.id, attackPathId)
        return relationsOf(entry, scenario.id)
      }),
    setTargets: (projectId, threatScenarioId, targets) =>
      run(() => {
        const { entry, scenario } = findThreatScenario(projectId, threatScenarioId)
        for (const { assetId, property } of targets) {
          if (!entry.assets.some((asset) => asset.id === assetId)) throw new ApiError(404, 'Asset not found.')
          if (!isThreatCause(entry, scenario.id, assetId, property)) {
            throw new ApiError(422, `Property ${property} of asset ${assetId} does not lead to a linked damage scenario.`)
          }
        }
        // Same rule as the UNIQUE constraint of `threat_scenario_asset_property`; how many per asset is up to the view.
        if (new Set(targets.map(({ assetId, property }) => `${assetId}:${property}`)).size !== targets.length) {
          throw new ApiError(422, 'Each asset property can only be targeted once.')
        }
        entry.threatTargets = [
          ...entry.threatTargets.filter((target) => target.threat_scenario_id !== scenario.id),
          ...targets.map(({ assetId, property }) => ({ threat_scenario_id: scenario.id, asset_id: assetId, property })),
        ]
        return relationsOf(entry, scenario.id)
      }),
    treatmentDecisions: (projectId, threatScenarioId) =>
      run(() => {
        const { entry, scenario } = findThreatScenario(projectId, threatScenarioId)
        // Updates the references to risk values, as the backend does when a rating changes.
        threatRisks(entry, scenario.id)
        return entry.treatmentDecisions.filter((decision) => decision.threat_scenario_id === scenario.id)
      }),
    createTreatmentDecision: (projectId, threatScenarioId, body) =>
      run(() => {
        const { entry, scenario } = findThreatScenario(projectId, threatScenarioId)
        validateDecision(body)
        const decision: TreatmentDecision = { ...body, id: crypto.randomUUID(), threat_scenario_id: scenario.id, version: 1 }
        entry.treatmentDecisions.push(decision)
        return decision
      }),
    updateTreatmentDecision: (projectId, seen, body) =>
      run(() => {
        const { decision } = findDecision(projectId, seen)
        validateDecision(body)
        return Object.assign(decision, body, { version: decision.version + 1 })
      }),
    deleteTreatmentDecision: (projectId, seen) =>
      run(() => {
        const { entry, decision } = findDecision(projectId, seen)
        entry.treatmentDecisions = entry.treatmentDecisions.filter((stored) => stored !== decision)
      }),
  }
}
