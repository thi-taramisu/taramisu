import { describe, expect, it } from 'vitest'
import type { TreeNode } from '../../api/models/tree'
import { canDrop, isDeletable, linkedParentIds } from './treeDragDrop'

const ts: TreeNode = { type: 'threat-scenarios', id: 'ts-01', code: 'TS-1', name: 'Firmware tampering' }
const ds1: TreeNode = { type: 'damage-scenarios', id: 'ds-01', code: 'DS-1', name: 'Loss of light', children: [ts] }
const ds2: TreeNode = { type: 'damage-scenarios', id: 'ds-02', code: 'DS-2', name: 'Glare', children: [] }
const asset: TreeNode = { type: 'assets', id: 'a-01', code: 'AS-1', name: 'Firmware', children: [ds1] }
const asset2: TreeNode = { type: 'assets', id: 'a-02', code: 'AS-2', name: 'Lens', children: [] }
const unassignedDs: TreeNode = { type: 'damage-scenarios', id: 'ds-03', code: 'DS-3', name: 'Overheating', children: [ts] }
const item: TreeNode = { type: 'items', id: 'i-01', name: 'Headlamp', children: [asset, asset2], unassigned: [unassignedDs, ds2] }
const other: TreeNode = {
  type: 'items', id: 'i-02', name: 'Rear lights', children: [],
  unassigned: [{ type: 'damage-scenarios', id: 'ds-09', code: 'DS-9', name: 'Dark' }],
}

describe('tree drag and drop rules', () => {
  it('reads the links from the positions below the item, also below unassigned elements', () => {
    expect([...linkedParentIds(item, ts)].toSorted()).toEqual(['ds-01', 'ds-03'])
    expect([...linkedParentIds(item, ds1)]).toEqual(['a-01'])
    expect(linkedParentIds(item, ds2).size).toBe(0)
  })

  it('allows a parent of the next level up in the same item that is not linked yet', () => {
    expect(canDrop({ node: ds2, item }, asset, item)).toBe(true)
    expect(canDrop({ node: ts, item, parent: ds1 }, ds2, item)).toBe(true)
  })

  it('rejects the wrong type, another item and parents that are already linked', () => {
    expect(canDrop({ node: ts, item, parent: ds1 }, asset2, item)).toBe(false)
    expect(canDrop({ node: ts, item, parent: ds1 }, ds1, item)).toBe(false)
    expect(canDrop({ node: ts, item, parent: ds1 }, unassignedDs, item)).toBe(false)
    expect(canDrop({ node: ts, item, parent: ds1 }, other.unassigned![0], other)).toBe(false)
    expect(canDrop({ node: asset, item }, item, item)).toBe(false)
    expect(canDrop({ node: item, item }, asset, item)).toBe(false)
  })

  it('leaves targets out that canLinkTo rules out', () => {
    expect(canDrop({ node: ds2, item }, asset, item, (target) => target.id !== 'a-01')).toBe(false)
    expect(canDrop({ node: ds2, item }, asset2, item, (target) => target.id !== 'a-01')).toBe(true)
  })

  it('offers only items for deleting so far', () => {
    expect(isDeletable('items')).toBe(true)
    expect(['assets', 'damage-scenarios', 'threat-scenarios', 'attack-paths'].map((type) => isDeletable(type as TreeNode['type']))).toEqual([false, false, false, false])
  })
})
