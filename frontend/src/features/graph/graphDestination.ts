import type { TreeNode } from '../../api/models/tree'
import { entityPath, findNodePaths, hierarchyPathKey } from '../workspace/entities'
import type { GraphElement } from './graphModel'

function sharedAncestors(path: readonly TreeNode[], current: readonly TreeNode[]) {
  let count = 0
  for (const [index, node] of path.entries()) {
    if (current[index]?.id !== node.id || current[index]?.type !== node.type) break
    count++
  }
  return count
}

function closestOccurrence(element: Pick<GraphElement, 'type' | 'id'>, tree: readonly TreeNode[], currentPath: readonly TreeNode[]) {
  const paths = findNodePaths(element.type, element.id, tree)
  let occurrence = paths[0]
  for (const path of paths.slice(1)) {
    if (sharedAncestors(path, currentPath) > sharedAncestors(occurrence, currentPath)) occurrence = path
  }

  return { occurrence, shared: paths.length > 1 }
}

/** Resolve the inspected element's occurrence before following one of its relations. */
export function graphSourcePath(
  element: Pick<GraphElement, 'type' | 'id'>,
  tree: readonly TreeNode[],
  currentPath: readonly TreeNode[],
): readonly TreeNode[] {
  return closestOccurrence(element, tree, currentPath).occurrence ?? currentPath
}

/** When the target occurs in several branches, stay as close as possible to the selected source occurrence. */
export function graphDestination(
  projectId: string,
  element: Pick<GraphElement, 'type' | 'id'>,
  params: URLSearchParams,
  tree: readonly TreeNode[],
  currentPath: readonly TreeNode[],
  editing: boolean,
) {
  const { occurrence, shared } = closestOccurrence(element, tree, currentPath)

  const next = new URLSearchParams(params)
  if (editing) {
    next.delete('view')
    next.delete('graphMode')
  } else next.set('view', 'graph')
  next.delete('hierarchy')
  if (shared && occurrence) next.set('hierarchy', hierarchyPathKey(occurrence))
  next.delete('itemId')
  const item = occurrence?.[0]
  if (element.type === 'damage-scenarios' && item?.type === 'items') next.set('itemId', item.id)
  return `${entityPath(projectId, element.type, element.id)}${next.size ? `?${next}` : ''}`
}
