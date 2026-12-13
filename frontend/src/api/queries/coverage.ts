import { useQuery } from '@tanstack/react-query'
import { useApi } from '../ApiProvider'
import type { CiaProperty, ItemAsset } from '../models/asset'
import type { ImpactRating } from '../models/damageScenario'
import type { ItemDefinition } from '../models/item'
import type { ThreatScenarioRisks, TreatmentOption } from '../models/threatScenario'
import type { EntityRef, TreeNode } from '../models/tree'

/** Everything below one item that says how far its analysis is. */
export interface ItemAnalysis {
  item: EntityRef
  definition: ItemDefinition
  assets: ItemAsset[]
  damageScenarios: (EntityRef & {
    /** Asset properties whose loss leads to the damage scenario. */
    causes: { assetId: string; property: CiaProperty }[]
    threatScenarios: EntityRef[]
    impactRatings: ImpactRating[]
  })[]
  threatScenarios: (EntityRef & { risks: ThreatScenarioRisks; treatment: TreatmentOption[] })[]
  attackPaths: (EntityRef & { rated: boolean })[]
}

/**
 * The analysis of the given items of a project, undefined while they load. One request per element, which is fine for the example project; projects from the
 * backend need an endpoint for it. One query, so a partly loaded project is not shown as a gap.
 */
export function useProjectAnalysis(projectId: string, items: TreeNode[] | undefined) {
  const { items: itemService, content, damageScenarios, threatScenarios, attackPaths } = useApi()
  return useQuery({
    // Below the project, so every change in the project refreshes it.
    queryKey: ['projects', projectId, 'analysis', items?.map(({ id, name }) => [id, name])],
    enabled: items !== undefined,
    queryFn: () =>
      Promise.all(
        (items ?? []).map(async ({ id, name }): Promise<ItemAnalysis> => {
          const [definition, assets, damages, threats, paths] = await Promise.all([
            itemService.get(projectId, id),
            content.assets(projectId, id),
            content.damageScenarios(projectId, id),
            content.threatScenarios(projectId, id),
            content.attackPaths(projectId, id),
          ])
          return {
            item: { id, code: '', name },
            definition,
            assets,
            damageScenarios: await Promise.all(damages.map(async (damage) => {
              const [relations, impactRatings] = await Promise.all([
                damageScenarios.relations(projectId, damage.id, id),
                damageScenarios.impactRatings(projectId, damage.id, id),
              ])
              return {
                ...damage,
                causes: relations.assets.flatMap((asset) => asset.linkedProperties.map((property) => ({ assetId: asset.id, property }))),
                threatScenarios: relations.threatScenarios,
                impactRatings,
              }
            })),
            threatScenarios: await Promise.all(threats.map(async (threat) => {
              const [risks, treatment] = await Promise.all([threatScenarios.risks(projectId, threat.id), threatScenarios.treatment(projectId, threat.id)])
              return { ...threat, risks, treatment }
            })),
            attackPaths: await Promise.all(paths.map(async (path) => ({ ...path, rated: (await attackPaths.rating(projectId, path.id)) !== null }))),
          }
        }),
      ),
  })
}
