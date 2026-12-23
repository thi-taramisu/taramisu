import { describe, expect, it } from 'vitest'
import { buildRelationGraph, elementKey, graphNeighborhood } from './graphModel'
import type { TreeNode } from '../../api/models/tree'
import type { ThreatScenarioRisks } from '../../api/models/threatScenario'
import { graphRiskThreats, withGraphRisks } from './graphRisks'

const damage: TreeNode = { type: 'damage-scenarios', id: 'ds', code: 'DS-1', name: 'Damage scenarios', children: [
  { type: 'threat-scenarios', id: 'ts', code: 'TS-1', name: 'Threat', children: [
    { type: 'attack-paths', id: 'ap1', code: 'AP-1', name: 'Unrated path' },
    { type: 'attack-paths', id: 'ap2', code: 'AP-2', name: 'Rated path' },
  ] },
] }
const tree: TreeNode = { type: 'items', id: 'item', name: 'Item', children: [
  { type: 'assets', id: 'asset', name: 'Asset', children: [damage] },
  { type: 'assets', id: 'other', name: 'Other asset', children: [damage] },
] }
const risks: ThreatScenarioRisks = {
  damageScenarios: [{
    id: 'ds', code: 'DS-1', name: 'Damage scenarios', targetedCauses: [],
    impactRatings: [{ id: 'impact-1', impact_category: 'SAFETY', rating_value: 'SEVERE' }],
  }],
  attackPaths: [{ id: 'ap2', code: 'AP-2', name: 'Rated path', feasibility: 'MEDIUM', isPartial: false }],
  feasibility: { rating: 'MEDIUM', attackPathId: 'ap2' },
  riskValues: [{ id: 'risk-1', impact_rating_id: 'impact-1', threat_scenario_id: 'ts', determination_method: 'RISK_MATRIX', risk_score: 4, version: 1 }],
}
const ratedGraph = (items: readonly TreeNode[] = [tree], response = risks) =>
  withGraphRisks(buildRelationGraph(items), new Map([['ts', response]]))

describe('relation graph', () => {
  it('deduplicates shared elements but preserves both asset links', () => {
    const graph = ratedGraph()
    expect(graph.elements.filter((el) => el.id === 'ds')).toHaveLength(1)
    expect(graph.relations.filter((el) => el.target === 'damage-scenarios:ds' && el.source.startsWith('assets:'))).toHaveLength(2)
  })
  it('directs attack paths to threats and threats to damage', () => {
    const graph = ratedGraph()
    expect(graph.relations).toEqual(expect.arrayContaining([
      expect.objectContaining({ source: 'attack-paths:ap2', target: 'threat-scenarios:ts', risk: 4 }),
      expect.objectContaining({ source: 'threat-scenarios:ts', target: 'damage-scenarios:ds', risk: 4 }),
    ]))
  })
  it('never assigns a rated path score to an unassessed sibling', () => {
    const graph = ratedGraph()
    expect(graph.elements.find((el) => el.id === 'ap1')?.risk).toBeNull()
    expect(graph.relations.find((el) => el.source === 'attack-paths:ap1')?.risk).toBeNull()
    expect(graph.elements.find((el) => el.id === 'ap2')?.risk).toBe(4)
  })
  it('uses the highest recorded score rather than inventing a risk matrix', () => {
    const updated = structuredClone(risks)
    updated.damageScenarios[0].impactRatings.push({ id: 'impact-2', impact_category: 'OPERATIONAL', rating_value: 'SEVERE' })
    updated.riskValues.push({ ...updated.riskValues[0], id: 'risk-2', impact_rating_id: 'impact-2', risk_score: 5 })
    expect(ratedGraph([tree], updated).elements.find((el) => el.id === 'ts')?.risk).toBe(5)
  })
  it('does not resolve a path code against an unrelated item', () => {
    const stale = structuredClone(risks)
    stale.attackPaths[0].id = 'other-id'
    stale.feasibility = { rating: 'MEDIUM', attackPathId: 'other-id' }
    const graph = ratedGraph([tree], stale)
    expect(graph.elements.find((el) => el.id === 'ap2')?.risk).toBeNull()
    expect(graph.relations.some((edge) => edge.source === 'attack-paths:other-id')).toBe(false)
  })
  it('loads the threats behind the asset damage without including other branches by name', () => {
    const unrelated = { ...damage, id: 'ds2', children: [{ ...damage.children![0], id: 'other-threat', children: [] }] }
    const graph = buildRelationGraph([tree, { type: 'items', id: 'item2', name: 'Elsewhere', unassigned: [unrelated] }])
    const visible = graphNeighborhood(graph, elementKey('assets', 'asset'))
    expect(visible.elements.filter(({ type }) => type === 'damage-scenarios').map(({ id }) => id)).toEqual(['ds'])
    expect(graphRiskThreats(graph, visible)).toEqual(['ts'])
    expect(withGraphRisks(graph, new Map([['ts', risks]])).elements.find(({ id }) => id === 'other')?.risk).toBe(4)
  })
  it.each([['items', 'item'], ['damage-scenarios', 'ds'], ['threat-scenarios', 'ts']] as const)('loads every threat behind the assets visible from %s', (type, id) => {
    const second: TreeNode = { ...damage, id: 'ds2', children: [{ ...damage.children![0], id: 'ts2', children: [] }] }
    const graph = buildRelationGraph([{ ...tree, children: [{ type: 'assets', id: 'asset', name: 'Asset', children: [damage, second] }] }])
    expect(graphRiskThreats(graph, graphNeighborhood(graph, elementKey(type, id)))).toEqual(['ts', 'ts2'])
  })
  it('includes unassigned elements with the elements below them but without a relation to the item', () => {
    const item: TreeNode = { type: 'items', id: 'item', name: 'Item', children: [], unassigned: [damage] }
    const graph = buildRelationGraph([item])
    expect(graph.elements.map((el) => el.id).toSorted()).toEqual(['ap1', 'ap2', 'ds', 'item', 'ts'])
    expect(graph.relations.map((edge) => edge.id).toSorted()).toEqual([
      'attack-paths:ap1->threat-scenarios:ts',
      'attack-paths:ap2->threat-scenarios:ts',
      'threat-scenarios:ts->damage-scenarios:ds',
    ])
  })
  it('does not relate an unassigned attack path to the threat its old risk row names', () => {
    const unlinked: TreeNode = { type: 'attack-paths', id: 'ap2', code: 'AP-2', name: 'Rated path' }
    const item: TreeNode = { type: 'items', id: 'item', name: 'Item', children: [
      { type: 'assets', id: 'asset', name: 'Asset', children: [{ ...damage, children: [{ type: 'threat-scenarios', id: 'ts', code: 'TS-1', name: 'Threat' }] }] },
    ], unassigned: [unlinked] }
    const graph = ratedGraph([item])
    expect(graph.elements.find((el) => el.id === 'ap2')?.risk).toBeNull()
    expect(graph.relations.some((edge) => edge.source === 'attack-paths:ap2')).toBe(false)
  })
  it('shows neighbors and asset context, and supports moving to another focus', () => {
    const graph = ratedGraph()
    const threat = graphNeighborhood(graph, elementKey('threat-scenarios', 'ts'))
    expect(threat.elements.map((el) => el.id)).toEqual(expect.arrayContaining(['ts', 'ap1', 'ap2', 'ds', 'asset', 'other']))
    expect(threat.elements.some((el) => el.id === 'item')).toBe(false)
    expect(graphNeighborhood(graph, 'attack-paths:ap2').elements.map((el) => el.id).toSorted()).toEqual(['ap2', 'ts'])
    expect(graphNeighborhood(graph, 'unknown').elements).toEqual([])
  })
})
