import type { EntityType, TreeNode } from '../../api/models/tree'
import { findNodePath } from './entities'

// Rules for dragging elements in the sidebar tree (#349). The tree of the example project shows every link as a
// position, so the links of an element are read from its positions below the item. In projects from the backend every
// element is directly below its item, so there the node names its parents (`linkedTo`).

/** Elements that can be linked by dropping them, with the type of the parent they link to. */
export const PARENT_TYPES = {
  'damage-scenarios': 'assets',
  'threat-scenarios': 'damage-scenarios',
  'attack-paths': 'threat-scenarios',
} as const satisfies Partial<Record<EntityType, EntityType>>

export type LinkableType = keyof typeof PARENT_TYPES

/**
 * A dragged tree position: the element, its item and the node it is shown below (none in "Unassigned"). That node can be
 * the item, so `moveSource` gives the parent the element is linked to.
 */
export interface TreeDrag {
  node: TreeNode
  item: TreeNode
  parent?: TreeNode
}

export function isLinkable(type: EntityType): type is LinkableType {
  return type in PARENT_TYPES
}

/** Ids of the parents the element is linked to: those it is shown below in its item and those the node names. */
export function linkedParentIds(item: TreeNode, node: Pick<TreeNode, 'type' | 'id' | 'linkedTo'>) {
  const found = new Set(node.linkedTo)
  function visit(parent: TreeNode, nodes: readonly TreeNode[] | undefined) {
    for (const child of nodes ?? []) {
      if (child.type === node.type && child.id === node.id) found.add(parent.id)
      visit(child, child.children)
    }
  }
  visit(item, item.children)
  // Elements in "Unassigned" have no link to the item, but the elements below them do have one to them.
  for (const root of item.unassigned ?? []) visit(root, root.children)
  found.delete(item.id)
  return found
}

/**
 * The parent whose link a move removes: the one the element was dragged from, or its only parent where the position
 * shows none. Undefined without a link, and with several parents when the position does not tell which one is meant.
 */
export function moveSource({ node, item, parent }: TreeDrag): TreeNode | undefined {
  if (!isLinkable(node.type)) return undefined
  const parentType = PARENT_TYPES[node.type]
  if (parent?.type === parentType) return parent
  const [id, ...others] = linkedParentIds(item, node)
  if (!id || others.length > 0) return undefined
  return findNodePath(parentType, id, [item])?.at(-1)
}

/** Only items can be deleted so far; the delete zone and dragging follow this when other types can be deleted. */
export function isDeletable(type: EntityType) {
  return type === 'items'
}

/**
 * Whether the dragged element can be linked to the target: a parent of its type in the same item that is not linked
 * yet. `canLinkTo` rules out targets the tree cannot tell apart, e.g. assets without C / I / A properties.
 */
export function canDrop(drag: TreeDrag, target: TreeNode, targetItem: TreeNode, canLinkTo: (target: TreeNode) => boolean = () => true) {
  return isLinkable(drag.node.type)
    && target.type === PARENT_TYPES[drag.node.type]
    && targetItem.id === drag.item.id
    && !linkedParentIds(drag.item, drag.node).has(target.id)
    && canLinkTo(target)
}
