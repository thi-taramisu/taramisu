import type { EntityType } from './models/tree'

/**
 * Whether the frontend can show and create elements of one type in a project. Items, assets, damage scenarios, threat
 * scenarios and attack paths work everywhere now; a type whose routes are not connected yet would be left out here
 * until its routes are available.
 */
export function canShowElements(_projectId: string, type: EntityType) {
  return type === 'items' || type === 'assets' || type === 'damage-scenarios' || type === 'threat-scenarios' || type === 'attack-paths'
}

/** Whether a project has the damage and threat scenarios, which the relations, usage and risks of its assets are built on. */
export function hasScenarios(projectId: string) {
  return canShowElements(projectId, 'damage-scenarios') && canShowElements(projectId, 'threat-scenarios')
}
