import type { ThreatScenarioRisks } from '../../api/models/threatScenario'
import { riskView } from '../threat-scenarios/riskView'
import { elementKey, type RelationGraph } from './graphModel'

/** Every threat that counts towards a visible element; those behind an asset's damage may be outside the neighborhood. */
export function graphRiskThreats(graph: RelationGraph, neighborhood: RelationGraph): string[] {
  const visible = new Set(neighborhood.elements.map(({ key }) => key))
  const damageKeys = new Set(neighborhood.elements.filter(({ type }) => type === 'damage-scenarios').map(({ key }) => key))
  for (const { source, target } of graph.relations) {
    if (source.startsWith('assets:') && visible.has(source)) damageKeys.add(target)
  }
  const threatKeys = new Set(graph.relations.filter(({ target }) => damageKeys.has(target)).map(({ source }) => source))
  return graph.elements.filter(({ type, key }) => type === 'threat-scenarios' &&
    (threatKeys.has(key) || visible.has(key))).map(({ id }) => id)
}

const record = (map: Map<string, number>, key: string, value: number) => map.set(key, Math.max(map.get(key) ?? 0, value))

/** Annotate existing relations only. An outdated risk response must not bring a removed link back. */
export function withGraphRisks(graph: RelationGraph, responses: ReadonlyMap<string, ThreatScenarioRisks>): RelationGraph {
  const linked = new Set(graph.relations.map(({ id }) => id))
  const scores = new Map<string, number>()
  const damageScores = new Map<string, number>()

  for (const [id, response] of responses) {
    const threat = elementKey('threat-scenarios', id)
    const result = riskView(response)
    let max = 0
    for (const group of result.groups) {
      const damage = elementKey('damage-scenarios', group.damageScenario.id)
      const relation = `${threat}->${damage}`
      if (group.max === null || !linked.has(relation)) continue
      record(scores, relation, group.max)
      record(damageScores, damage, group.max)
      max = Math.max(max, group.max)
    }
    if (!max || !result.feasibility.decisive) continue
    const path = elementKey('attack-paths', result.feasibility.decisive.id)
    const relation = `${path}->${threat}`
    if (linked.has(relation)) record(scores, relation, max)
  }

  const elements = new Map<string, number>()
  const relations = graph.relations.map((relation) => {
    const risk = scores.get(relation.id) ?? (relation.source.startsWith('assets:') ? damageScores.get(relation.target) : undefined) ?? null
    if (risk !== null) {
      record(elements, relation.source, risk)
      record(elements, relation.target, risk)
    }
    return { ...relation, risk }
  })
  return { elements: graph.elements.map((element) => ({ ...element, risk: elements.get(element.key) ?? null })), relations }
}
