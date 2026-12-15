import { describe, expect, it } from 'vitest'
import { buildItemTree, type ItemElements } from './itemTree'
import type { TreeNode } from './models/tree'

const ref = (id: string) => ({ id, code: id.toUpperCase(), name: `Name of ${id}` })
const link = (threatScenarioId: string, otherId: string) => ({ id: `${threatScenarioId}-${otherId}`, threatScenarioId, otherId })
const empty: ItemElements = { assets: [], damageScenarios: [], threatScenarios: [], attackPaths: [], damageLinks: [], pathLinks: [] }

/** The tree as nested ids, e.g. `as-1(ds-1(ts-1))`. */
const outline = (nodes: TreeNode[]): string[] => nodes.map((node) => node.children ? `${node.id}(${outline(node.children).join(' ')})` : node.id)
const outlines = (elements: Partial<ItemElements>) => {
  const { children, unassigned } = buildItemTree({ ...empty, ...elements })
  return { children: outline(children), unassigned: outline(unassigned) }
}

describe('buildItemTree', () => {
  it('nests the elements below the parents they are linked to', () => {
    expect(outlines({
      assets: [ref('as-1'), ref('as-2')],
      damageScenarios: [{ ...ref('ds-1'), assetIds: ['as-1'] }],
      threatScenarios: [ref('ts-1')],
      attackPaths: [ref('ap-1'), ref('ap-2')],
      damageLinks: [link('ts-1', 'ds-1')],
      pathLinks: [link('ts-1', 'ap-1'), link('ts-1', 'ap-2')],
    })).toEqual({ children: ['as-1(ds-1(ts-1(ap-1 ap-2)))', 'as-2'], unassigned: [] })
  })

  it('lists an element with several parents below each of them', () => {
    expect(outlines({
      assets: [ref('as-1'), ref('as-2')],
      damageScenarios: [{ ...ref('ds-1'), assetIds: ['as-1', 'as-2'] }, { ...ref('ds-2'), assetIds: ['as-2'] }],
      threatScenarios: [ref('ts-1')],
      damageLinks: [link('ts-1', 'ds-1'), link('ts-1', 'ds-2')],
    })).toEqual({ children: ['as-1(ds-1(ts-1))', 'as-2(ds-1(ts-1) ds-2(ts-1))'], unassigned: [] })
  })

  it('keeps elements without a parent unassigned, with the elements below them', () => {
    expect(outlines({
      damageScenarios: [{ ...ref('ds-1'), assetIds: [] }],
      threatScenarios: [ref('ts-1'), ref('ts-2')],
      attackPaths: [ref('ap-1'), ref('ap-2')],
      damageLinks: [link('ts-1', 'ds-1')],
      pathLinks: [link('ts-2', 'ap-1')],
    })).toEqual({ children: [], unassigned: ['ds-1(ts-1)', 'ts-2(ap-1)', 'ap-2'] })
  })

  it('shows an element whose parent is missing as unassigned instead of hiding it', () => {
    expect(outlines({
      damageScenarios: [{ ...ref('ds-1'), assetIds: ['deleted'] }],
      threatScenarios: [ref('ts-1')],
      attackPaths: [ref('ap-1')],
      damageLinks: [link('ts-1', 'deleted')],
      pathLinks: [link('deleted', 'ap-1')],
    })).toEqual({ children: [], unassigned: ['ds-1', 'ts-1', 'ap-1'] })
  })
})
