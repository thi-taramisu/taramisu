import { describe, expect, it } from 'vitest'
import type { TreeNode } from '../../api/models/tree'
import { findNodePaths, sharedNodeKeys } from './entities'

const leaf: TreeNode = { type: 'attack-paths', id: 'shared', name: 'Path' }

describe('shared hierarchy metadata', () => {
  it('counts shared occurrences across children and unassigned subtrees, keeping types distinct', () => {
    const nodes: TreeNode[] = [{ type: 'items', id: 'item', name: 'Item', children: [
      { type: 'assets', id: 'shared', name: 'Path', children: [leaf] },
    ], unassigned: [{ type: 'threat-scenarios', id: 'unlinked', name: 'Threat', children: [leaf] }] }]
    expect([...sharedNodeKeys(nodes)]).toEqual(['attack-paths/shared'])
    expect(findNodePaths('attack-paths', 'shared', nodes).map((path) => path.map((node) => node.id)))
      .toEqual([['item', 'shared', 'shared'], ['item', 'unlinked', 'shared']])
    expect(findNodePaths('threat-scenarios', 'unlinked', nodes)).toHaveLength(1)
  })

  it('drops shared markers when a relation disappears without retaining the previous tree', () => {
    const nodes: TreeNode[] = [{ type: 'items', id: 'item', name: 'Item', children: [
      { type: 'assets', id: 'first', name: 'Same name', children: [leaf] },
      { type: 'assets', id: 'second', name: 'Same name', children: [leaf] },
    ] }]
    expect(sharedNodeKeys(nodes).has('attack-paths/shared')).toBe(true)
    expect(sharedNodeKeys([{ ...nodes[0], children: [nodes[0].children![0]] }]).size).toBe(0)
    expect(sharedNodeKeys([]).size).toBe(0)
  })
})
