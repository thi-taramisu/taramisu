import type { EntityRef, TreeNode } from './models/tree'
import type { ThreatLink } from './threatLinks'

/** The elements of an item and their links, as the backend stores them. */
export interface ItemElements {
  assets: EntityRef[]
  /** The damage scenarios with the assets whose properties they are linked to. */
  damageScenarios: (EntityRef & { assetIds: string[] })[]
  threatScenarios: EntityRef[]
  attackPaths: EntityRef[]
  /** `otherId` is the damage scenario. */
  damageLinks: ThreatLink[]
  /** `otherId` is the attack path. */
  pathLinks: ThreatLink[]
}

/**
 * The tree of an item as in the example project: asset, damage scenario, threat scenario, attack path. An element with
 * several parents is listed below each of them. Elements without a parent are unassigned, with the elements below them;
 * so are those whose parent is not among the elements, e.g. deleted while they were read, as they would be missing else.
 */
export function buildItemTree({ assets, damageScenarios, threatScenarios, attackPaths, damageLinks, pathLinks }: ItemElements) {
  const paths = attackPaths.map((path) => ({
    node: toNode('attack-paths', path),
    parentIds: pathLinks.filter((link) => link.otherId === path.id).map((link) => link.threatScenarioId),
  }))
  const threats = threatScenarios.map((threat) => ({
    node: toNode('threat-scenarios', threat, paths),
    parentIds: damageLinks.filter((link) => link.threatScenarioId === threat.id).map((link) => link.otherId),
  }))
  const damages = damageScenarios.map((damage) => ({ node: toNode('damage-scenarios', damage, threats), parentIds: damage.assetIds }))
  return {
    children: assets.map((asset) => toNode('assets', asset, damages)),
    unassigned: [...withoutParent(damages, assets), ...withoutParent(threats, damageScenarios), ...withoutParent(paths, threatScenarios)],
  }
}

/** An element with the ids of the elements one level up that it is linked to. */
interface LinkedNode {
  node: TreeNode
  parentIds: string[]
}

function toNode(type: TreeNode['type'], { id, code, name }: EntityRef, below: LinkedNode[] = []): TreeNode {
  const children = below.filter(({ parentIds }) => parentIds.includes(id)).map(({ node }) => node)
  return { type, id, code, name, ...(children.length > 0 && { children }) }
}

function withoutParent(nodes: LinkedNode[], parents: { id: string }[]) {
  return nodes.filter(({ parentIds }) => !parents.some((parent) => parentIds.includes(parent.id))).map(({ node }) => node)
}
