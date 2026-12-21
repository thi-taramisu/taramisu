import { describe, expect, it } from 'vitest'
import { createMockItemApi } from '@/test/mocks/mockItemApi'
import { unlinkInTree } from './treeUnlink'

const project = 'headlamp'

/** A damage scenario with two causes on AS-1 and one on AS-3, and two threat scenarios that target them. */
async function setup() {
  const api = createMockItemApi()
  const glare = await api.damageScenarios.create(project, {
    item_definition_id: 'i-01',
    title: 'Glare',
    asset_properties: [{ asset_id: 'a-01', property: 'I' }, { asset_id: 'a-01', property: 'A' }, { asset_id: 'a-03', property: 'I' }],
  })
  const threat = (title: string) => api.threatScenarios.create(project, { item_definition_id: 'i-01', title, damage_scenario_ids: [glare.id] })
  const [first, second] = [await threat('First'), await threat('Second')]
  await api.threatScenarios.setTargets(project, first.id, [{ assetId: 'a-01', property: 'I' }, { assetId: 'a-03', property: 'I' }])
  await api.threatScenarios.setTargets(project, second.id, [{ assetId: 'a-01', property: 'A' }])
  const targets = async (id: string) => (await api.threatScenarios.relations(project, id)).targets.map((t) => `${t.assetId}:${t.property}`).toSorted()
  return { api, glare, first, second, targets }
}

describe('unlinkInTree', () => {
  it('restores the targets of every threat scenario of a damage scenario unlinked from an asset', async () => {
    const { api, glare, first, second, targets } = await setup()

    const { undo } = await unlinkInTree(api, project, { type: 'damage-scenarios', id: glare.id, from: 'a-01' })
    expect([await targets(first.id), await targets(second.id)]).toEqual([['a-03:I'], []])

    await undo()
    expect([await targets(first.id), await targets(second.id)]).toEqual([['a-01:I', 'a-03:I'], ['a-01:A']])
  })

  it('keeps the changes made to the targets before the undo', async () => {
    const { api, glare, first, targets } = await setup()
    const { undo } = await unlinkInTree(api, project, { type: 'damage-scenarios', id: glare.id, from: 'a-01' })
    // AS-3 was not affected by the unlink, so the undo must not bring this target back.
    await api.threatScenarios.setTargets(project, first.id, [])

    await undo()
    expect(await targets(first.id)).toEqual(['a-01:I'])
  })

  it('leaves out targets that no longer lead to a linked damage scenario', async () => {
    const { api, glare, first, targets } = await setup()
    const { undo } = await unlinkInTree(api, project, { type: 'threat-scenarios', id: first.id, from: glare.id })
    await api.damageScenarios.unlinkAsset(project, glare.id, 'a-01')

    await undo()
    expect(await targets(first.id)).toEqual(['a-03:I'])
  })

  it('rejects a link that does not exist with 404 instead of reporting it as removed', async () => {
    const { api, glare, first } = await setup()
    // As the backend adapters, which take removing a missing link as done.
    api.threatScenarios.unlinkDamageScenario = (projectId, id) => api.threatScenarios.relations(projectId, id)
    api.attackPaths.unlinkThreatScenario = (projectId, id) => api.attackPaths.relations(projectId, id)
    const path = await api.attackPaths.create(project, { item_definition_id: 'i-01', title: 'Inject', threat_scenario_ids: [first.id] })

    for (const link of [
      { type: 'damage-scenarios', id: glare.id },
      { type: 'threat-scenarios', id: first.id },
      { type: 'attack-paths', id: path.id },
    ] as const) {
      await expect(unlinkInTree(api, project, { ...link, from: 'i-01' })).rejects.toMatchObject({ status: 404 })
    }
  })
})
