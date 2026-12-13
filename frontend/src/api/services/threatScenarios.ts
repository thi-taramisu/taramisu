import type {
  PatchThreatScenarioBody,
  ThreatScenario,
  ThreatScenarioBody,
  ThreatScenarioRelations,
  ThreatScenarioRisks,
  ThreatTarget,
  TreatmentOption,
} from '../models/threatScenario'

/**
 * Threat scenarios with their links. `../threatScenarios.ts` implements them on the backend's routes,
 * `../mocks/mockThreatScenarios.ts` in memory; calls reject with an `ApiError` like the item service.
 */
export interface ThreatScenarioService {
  /** Rejects with 422 if a damage scenario is not one of the item or is given twice. */
  create(projectId: string, body: ThreatScenarioBody): Promise<ThreatScenario>
  get(projectId: string, threatScenarioId: string): Promise<ThreatScenario>
  /** Rejects with 412 if the threat scenario changed since `version` was loaded. */
  update(projectId: string, threatScenarioId: string, body: PatchThreatScenarioBody, version?: number): Promise<ThreatScenario>
  /** Deletes the threat scenario with its links, targets and risk values. */
  delete(projectId: string, threatScenarioId: string, version?: number): Promise<void>
  relations(projectId: string, threatScenarioId: string): Promise<ThreatScenarioRelations>
  linkDamageScenario(projectId: string, threatScenarioId: string, damageScenarioId: string): Promise<ThreatScenarioRelations>
  unlinkDamageScenario(projectId: string, threatScenarioId: string, damageScenarioId: string): Promise<ThreatScenarioRelations>
  linkAttackPath(projectId: string, threatScenarioId: string, attackPathId: string): Promise<ThreatScenarioRelations>
  unlinkAttackPath(projectId: string, threatScenarioId: string, attackPathId: string): Promise<ThreatScenarioRelations>
  /** Risk values and aggregated feasibility, calculated by the backend, with the ratings they come from. */
  risks(projectId: string, threatScenarioId: string): Promise<ThreatScenarioRisks>
  /** Selected treatment options [RQ-15-17]; empty while the treatment is open. Mocked until the decisions are connected (#356). */
  treatment(projectId: string, threatScenarioId: string): Promise<TreatmentOption[]>
  /** Replaces all targets; each has to be a cause of a linked damage scenario. */
  setTargets(projectId: string, threatScenarioId: string, targets: ThreatTarget[]): Promise<ThreatScenarioRelations>
}
