import { isExampleProject } from './mocks/data/headlamp'
import type { EntityType } from './models/tree'

/**
 * Whether the frontend can show and create elements of one type in a project. Items and attack paths work everywhere;
 * assets and scenarios only in the mocked example project so far. Projects from the backend
 * get each type once its routes are connected, one by one (e.g. threat scenarios #379, damage scenarios #350), by
 * adding the type here. Components ask this instead of checking for the example project themselves.
 */
export function canShowElements(projectId: string, type: EntityType) {
  return type === 'items' || type === 'attack-paths' || isExampleProject(projectId)
}
