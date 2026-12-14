// Elements of the TARA hierarchy as the sidebar tree shows them. Not in the backend spec; the tree is
// assembled from the items and assets of the backend, and from the mock item API for the scenarios.

export type EntityType = 'items' | 'assets' | 'damage-scenarios' | 'threat-scenarios' | 'attack-paths'

/** One occurrence of an entity in the navigation hierarchy; relations can have several parents. */
export interface TreeNode {
  type: EntityType
  id: string
  /** Display ID such as A-01; items have none (interactive wireframe). */
  code?: string
  name: string
  children?: TreeNode[]
  /**
   * Ids of the parents the element is linked to, where its position does not show them: the elements of projects from
   * the backend are all listed directly below their item.
   */
  linkedTo?: string[]
  /** Items only: elements of the item without links yet, shown in its "Unassigned" section. */
  unassigned?: TreeNode[]
}

/** The node with the parents it is linked to, if there are any. */
export function withParents(node: TreeNode, parentIds: string[]): TreeNode {
  return parentIds.length ? { ...node, linkedTo: parentIds } : node
}

/** Reference to an element with its display ID, e.g. in the asset and risk tables. */
export interface EntityRef {
  id: string
  code: string
  name: string
}
