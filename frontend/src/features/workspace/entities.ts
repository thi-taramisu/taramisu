import type { EntityType, TreeNode } from '../../api/models/tree'

// Element types of the TARA hierarchy with their URL segment and tabs, as in the Concept 2 wireframes.
// The URLs are flat per type (not nested), because the relations are many-to-many: one threat
// scenario can belong to several damage scenarios, so it has no single parent path.

export interface EntityTab {
  /** Path segment below the entity URL, '' is the index tab. */
  path: string
  label: string
}

function tabs(...labels: string[]): EntityTab[] {
  return labels.map((label, i) => ({ path: i === 0 ? '' : label.toLowerCase(), label }))
}

export const ENTITY_TYPES: Record<EntityType, { label: string; tabs: EntityTab[] }> = {
  items: { label: 'Item', tabs: tabs('Definition', 'Assets', 'Review') },
  assets: { label: 'Asset', tabs: tabs('Definition', 'Risks', 'Relations') },
  'damage-scenarios': { label: 'Damage scenario', tabs: tabs('Definition', 'Impact', 'Relations') },
  'threat-scenarios': { label: 'Threat scenario', tabs: tabs('Definition', 'Risks', 'Treatment', 'Relations') },
  'attack-paths': { label: 'Attack path', tabs: tabs('Definition', 'Rating', 'Relations') },
}

/** Code and name for the hierarchy's accessible names, e.g. "AS-1 Firmware"; the visible tree label shows the name only. */
export function entityTitle({ code, name }: Pick<TreeNode, 'code' | 'name'>) {
  return code ? `${formatEntityId(code)} ${name}` : name
}

export function filterEntities<T extends Pick<TreeNode, 'code' | 'name'>>(options: T[], query: string): T[] {
  const terms = query.toLowerCase().trim().split(/\s+/).filter(Boolean)
  if (!terms.length) return options
  return options.filter((option) => {
    const title = entityTitle(option).toLowerCase()
    return terms.every((term) => title.includes(term))
  })
}

/** Display IDs retain their agreed type prefix and have no padding. */
export function formatEntityId(code: string): string
export function formatEntityId(code: string | undefined): string | undefined
export function formatEntityId(code: string | undefined) {
  if (code === undefined) return undefined
  const match = /^(AS|DS|TS|AP|IT)-?(\d+)$/.exec(code)
  if (!match) return code
  return `${match[1]}-${match[2].replace(/^0+(?=\d)/, '')}`
}

/** Display IDs of several elements for a running text, e.g. "DS-1, DS-2". */
export const entityCodes = (entities: { code: string }[]) => entities.map(({ code }) => formatEntityId(code)).join(', ')

export function entityPath(projectId: string, type: EntityType, id: string) {
  return `/projects/${projectId}/${type}/${id}`
}

/** Query of a link to the project page: the choice between hierarchy paths and the owning item only apply to elements. */
export function projectSearch(search: string): string {
  const params = new URLSearchParams(search)
  params.delete('hierarchy')
  params.delete('itemId')
  return params.size ? `?${params}` : ''
}

/** Everything the tree shows below a node: its children and, for items, the "Unassigned" section. */
export function nodesBelow(node: TreeNode): TreeNode[] {
  return [...(node.children ?? []), ...(node.unassigned ?? [])]
}

/** Whether the item's "Unassigned" section lists the element itself, i.e. the element has no link upwards yet. */
export function isUnassignedIn(item: TreeNode, type: EntityType, id: string): boolean {
  return item.unassigned?.some((node) => node.type === type && node.id === id) ?? false
}

/** First occurrence of the entity in the tree, depth-first. */
export function findNode(type: EntityType, id: string, nodes: TreeNode[]): TreeNode | undefined {
  return findNodePath(type, id, nodes)?.at(-1)
}

/** First matching relation path, consistent with findNode for shared entities. */
export function findNodePath(type: EntityType, id: string, nodes: TreeNode[]): TreeNode[] | undefined {
  for (const node of nodes) {
    if (node.type === type && node.id === id) return [node]
    const path = findNodePath(type, id, nodesBelow(node))
    if (path) return [node, ...path]
  }
  return undefined
}

/** Every occurrence, because an analysis element can have several parents. */
export function findNodePaths(type: EntityType, id: string, nodes: readonly TreeNode[]): TreeNode[][] {
  return nodes.flatMap((node) => {
    if (node.type === type && node.id === id) return [[node]]
    return findNodePaths(type, id, nodesBelow(node)).map((path) => [node, ...path])
  })
}

/** Names and display codes may change; a path is identified by its types and technical IDs. */
export function hierarchyPathKey(path: readonly TreeNode[]): string {
  return JSON.stringify(path.map(({ type, id }) => [type, id]))
}

export function selectedHierarchyPath(paths: TreeNode[][], search: string): TreeNode[] | undefined {
  const selected = new URLSearchParams(search).get('hierarchy')
  return paths.find((path) => hierarchyPathKey(path) === selected) ?? paths[0]
}

/** Keep unrelated query parameters and only carry a hierarchy when a choice was needed. */
export function hierarchySearch(search: string, path: readonly TreeNode[], shared = false): string {
  const params = new URLSearchParams(search)
  if (shared || params.has('hierarchy')) params.set('hierarchy', hierarchyPathKey(path))
  return params.size ? `?${params}` : ''
}

/** Count occurrences in one traversal, including unassigned elements, rather than searching from every row. */
export function sharedNodeKeys(nodes: readonly TreeNode[]): ReadonlySet<string> {
  const seen = new Set<string>()
  const shared = new Set<string>()
  const pending = [...nodes]
  while (pending.length) {
    const node = pending.pop()!
    const key = `${node.type}/${node.id}`
    if (seen.has(key)) shared.add(key)
    else seen.add(key)
    for (const child of nodesBelow(node)) pending.push(child)
  }
  return shared
}
