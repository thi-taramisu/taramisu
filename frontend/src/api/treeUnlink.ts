import { ApiError } from './errors'
import type { ThreatCause, ThreatScenarioRelations, ThreatTarget } from './models/threatScenario'
import type { ItemApi } from './services/items'

/** The link of an element to a parent in the tree: an asset, a damage scenario or a threat scenario. */
export interface TreeUnlink {
  type: 'damage-scenarios' | 'threat-scenarios' | 'attack-paths'
  id: string
  from: string
}

type Api = Pick<ItemApi, 'damageScenarios' | 'threatScenarios' | 'attackPaths'>
type Cause = { damageScenarioId: string } & ThreatTarget

const linkNotFound = () => new ApiError(404, 'Link not found.')
const isSame = (a: ThreatTarget, b: ThreatTarget) => a.assetId === b.assetId && a.property === b.property

function causesOf({ damageScenarios }: ThreatScenarioRelations): Cause[] {
  return damageScenarios.flatMap((ds) => ds.causes.map(({ asset, property }: ThreatCause) => ({ damageScenarioId: ds.id, assetId: asset.id, property })))
}

/**
 * The targets that go with the causes an unlink takes away. Returns the step that adds them again once the link is
 * back. It only adds what is missing and still leads to a linked damage scenario, so changes made meanwhile stay.
 */
async function rememberTargets(api: Api, projectId: string, threatIds: string[], isTakenAway: (cause: Cause) => boolean) {
  const lost = await Promise.all(threatIds.map(async (id) => {
    const relations = await api.threatScenarios.relations(projectId, id)
    const remaining = causesOf(relations).filter((cause) => !isTakenAway(cause))
    return { id, targets: relations.targets.filter((target) => !remaining.some((cause) => isSame(cause, target))) }
  }))
  return async () => {
    for (const { id, targets } of lost) {
      if (targets.length === 0) continue
      const relations = await api.threatScenarios.relations(projectId, id)
      const causes = causesOf(relations)
      const missing = targets.filter((target) => !relations.targets.some((other) => isSame(other, target)) && causes.some((cause) => isSame(cause, target)))
      if (missing.length) await api.threatScenarios.setTargets(projectId, id, [...relations.targets, ...missing])
    }
  }
}

/**
 * Removes the link of an element to a parent. Resolves with the step that restores it: a damage scenario gets back the
 * properties it was linked with, and the threat scenarios the targets that were removed with the link. Rejects with 404
 * if there is no such link, as the backend adapters take removing a missing link as done.
 */
export async function unlinkInTree(api: Api, projectId: string, { type, id, from }: TreeUnlink): Promise<{ undo: () => Promise<void> }> {
  switch (type) {
    case 'damage-scenarios': {
      const { assets, threatScenarios } = await api.damageScenarios.relations(projectId, id)
      const linked = assets.find((asset) => asset.id === from)
      if (!linked) throw linkNotFound()
      const restoreTargets = await rememberTargets(api, projectId, threatScenarios.map((threat) => threat.id), (cause) => cause.damageScenarioId === id && cause.assetId === from)
      await api.damageScenarios.unlinkAsset(projectId, id, from)
      return {
        undo: async () => {
          await api.damageScenarios.linkAsset(projectId, id, from, linked.linkedProperties)
          await restoreTargets()
        },
      }
    }
    case 'threat-scenarios': {
      const { damageScenarios } = await api.threatScenarios.relations(projectId, id)
      if (!damageScenarios.some((ds) => ds.id === from)) throw linkNotFound()
      const restoreTargets = await rememberTargets(api, projectId, [id], (cause) => cause.damageScenarioId === from)
      await api.threatScenarios.unlinkDamageScenario(projectId, id, from)
      return {
        undo: async () => {
          await api.threatScenarios.linkDamageScenario(projectId, id, from)
          await restoreTargets()
        },
      }
    }
    case 'attack-paths': {
      const { threatScenarios } = await api.attackPaths.relations(projectId, id)
      if (!threatScenarios.some((threat) => threat.id === from)) throw linkNotFound()
      await api.attackPaths.unlinkThreatScenario(projectId, id, from)
      return { undo: async () => { await api.attackPaths.linkThreatScenario(projectId, id, from) } }
    }
  }
}
