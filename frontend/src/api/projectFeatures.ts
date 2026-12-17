import { isExampleProject } from '../test/mocks/data/headlamp'
import type { EntityType } from './models/tree'

/**
 * Whether the frontend can show and create elements of one type in a project. Items, assets, damage scenarios, threat
 * scenarios and attack paths work everywhere now; a type whose routes are not connected yet would be left out here
 * for projects from the backend. Components ask this instead of checking for the example project themselves.
 */
export function canShowElements(projectId: string, type: EntityType) {
  return type === 'items' || type === 'assets' || type === 'damage-scenarios' || type === 'threat-scenarios' || type === 'attack-paths' || isExampleProject(projectId)
}

/** Whether a project has the damage and threat scenarios, which the relations, usage and risks of its assets are built on. */
export function hasScenarios(projectId: string) {
  return canShowElements(projectId, 'damage-scenarios') && canShowElements(projectId, 'threat-scenarios')
}

/** Whether the assets of a project name their component or interface. Assets from the backend have no such field. */
export function hasAssetComponents(projectId: string) {
  return isExampleProject(projectId)
}

/**
 * Whether a project has the risk table of its items. Projects from the backend do not yet: it is outside #254, which
 * connects the risks of threat scenarios.
 */
export function hasItemRiskTable(projectId: string) {
  return isExampleProject(projectId)
}
