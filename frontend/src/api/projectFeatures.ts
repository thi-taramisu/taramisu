import { isExampleProject } from './mocks/data/headlamp'

/**
 * Availability of the asset and scenario views. These still belong to the example project;
 * real attack paths have their own adapter and are offered independently of this legacy flag.
 */
export function hasContentBelowItems(projectId: string) {
  return isExampleProject(projectId)
}
