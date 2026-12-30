import type { EntityType, TreeNode } from '../../api/models/tree'

export interface GraphElement {
  key: string
  id: string
  type: EntityType
  code?: string
  name: string
  risk: number | null
}
export interface GraphRelation {
  id: string
  source: string
  target: string
  risk: number | null
}
export interface RelationGraph {
  elements: GraphElement[]
  relations: GraphRelation[]
}
export const elementKey = (type: EntityType, id: string) => `${type}:${id}`

/** Merge repeated tree occurrences into entities; preserve every distinct relation. */
export function buildRelationGraph(items: readonly TreeNode[]): RelationGraph {
  const elements = new Map<string, GraphElement>()
  const relations = new Map<string, GraphRelation>()
  function visit(node: TreeNode, parentKey?: string) {
    const { type, id, code, name } = node
    const key = elementKey(type, id)
    if (!elements.has(key)) elements.set(key, { key, type, id, code, name, risk: null })
    if (parentKey) {
      // Attack paths lead to threats; threats lead to damage. The tree is ordered the other way.
      const upward = type === 'attack-paths' || type === 'threat-scenarios'
      const [source, target] = upward ? [key, parentKey] : [parentKey, key]
      const relationId = `${source}->${target}`
      relations.set(relationId, { id: relationId, source, target, risk: null })
    }
    node.children?.forEach((child) => visit(child, key))
    node.unassigned?.forEach((child) => visit(child))
  }
  items.forEach((item) => visit(item))
  return { elements: [...elements.values()], relations: [...relations.values()] }
}

/** One-hop relations around the active element, plus the owning asset as context for threats. */
export function graphNeighborhood(graph: RelationGraph, focus: string): RelationGraph {
  const keys = new Set([focus])
  for (const edge of graph.relations) {
    if (edge.source === focus) keys.add(edge.target)
    if (edge.target === focus) keys.add(edge.source)
  }
  if (graph.elements.find((element) => element.key === focus)?.type === 'threat-scenarios') {
    for (const edge of graph.relations) {
      if (keys.has(edge.target) && edge.source.startsWith('assets:')) keys.add(edge.source)
    }
  }
  return {
    elements: graph.elements.filter((element) => keys.has(element.key)),
    relations: graph.relations.filter((edge) => keys.has(edge.source) && keys.has(edge.target)),
  }
}
