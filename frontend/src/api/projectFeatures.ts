import { isExampleProject } from './mocks/data/headlamp'

/**
 * Whether the frontend can show and create elements below the items of a project (assets, risks, scenarios,
 * attack paths). Only the mocked example project can so far; projects from the backend follow once those
 * routes are connected (#250). Components ask this instead of checking for the example project themselves.
 */
export function hasContentBelowItems(projectId: string) {
  return isExampleProject(projectId)
}
