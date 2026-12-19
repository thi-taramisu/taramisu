import { describe, expect, it } from 'vitest'
import type { TreeNode } from '../../api/models/tree'
import { hierarchyPathKey } from '../workspace/entities'
import { graphDestination, graphSourcePath } from './graphDestination'

const damage = { type: 'damage-scenarios', id: 'damage', name: 'Damage' } satisfies TreeNode
const item = {
  type: 'items', id: 'item', name: 'Item', children: [
    { type: 'assets', id: 'first', name: 'First asset', children: [damage] },
    { type: 'assets', id: 'second', name: 'Second asset', children: [damage] },
  ],
} satisfies TreeNode
const unassigned = { type: 'attack-paths', id: 'path', name: 'Unassigned path' } satisfies TreeNode
const otherItem = { type: 'items', id: 'other', name: 'Other item', unassigned: [unassigned] } satisfies TreeNode
const tree = [item, otherItem]
const source = [item, item.children[1]]
const current = new URLSearchParams({ view: 'graph', graphMode: 'minimal', hierarchy: hierarchyPathKey(source), filter: 'mine', itemId: 'stale' })

describe('graph navigation', () => {
  it('selects the occurrence below the current branch for a shared damage scenario', () => {
    const target = new URL(graphDestination('project', damage, current, tree, source, false), 'http://localhost')

    expect(target.pathname).toBe('/projects/project/damage-scenarios/damage')
    expect(Object.fromEntries(target.searchParams)).toEqual({
      view: 'graph', graphMode: 'minimal', filter: 'mine',
      hierarchy: hierarchyPathKey([...source, damage]),
      itemId: item.id,
    })
  })

  it('follows a shared damage scenario from the inspected asset instead of the focused item', () => {
    const inspectedPath = graphSourcePath(source[1], tree, [item])
    const target = new URL(graphDestination('project', damage, current, tree, inspectedPath, false), 'http://localhost')

    expect(target.searchParams.get('hierarchy')).toBe(hierarchyPathKey([...source, damage]))
  })

  it('drops the source hierarchy and owner when editing an unassigned attack path', () => {
    const target = new URL(graphDestination('project', unassigned, current, tree, source, true), 'http://localhost')

    expect(target.pathname).toBe('/projects/project/attack-paths/path')
    expect(Object.fromEntries(target.searchParams)).toEqual({ filter: 'mine' })
  })
})
