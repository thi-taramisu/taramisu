import type { AssetRelations } from '../../api/models/asset'

/** Treat a threat that directly targets a property as direct, even when it also reaches the asset via damage. */
export function assetScenarioLinks({ damageScenarios, threatScenarios }: AssetRelations) {
  return {
    damageScenarios,
    targeting: threatScenarios.filter(({ targetedProperties }) => targetedProperties.length > 0),
    viaDamage: threatScenarios.filter(({ targetedProperties }) => targetedProperties.length === 0),
  }
}
