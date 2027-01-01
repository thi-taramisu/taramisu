import type { EntityRef } from './tree'
import type { Versioned } from '../versions'

// Assets follow `ASSET` and `ASSET_CYBERSECURITY_PROPERTY` of the data model. `../assets.ts` maps the backend's
// asset and property routes to these view types.

export type CiaProperty = 'C' | 'I' | 'A'

/** Asset rows of the item views. */
export interface ItemAsset extends EntityRef {
  component: string
  properties: CiaProperty[]
  damageScenarios: number | null
  threatScenarios: number | null
  /** Highest risk value of the related threat scenarios, null if nothing is rated. */
  maxRisk: number | null
}

export type NewAsset = Pick<ItemAsset, 'name' | 'properties'>

/** How the asset was identified (15.3.2 NOTE 2). */
export type IdentificationSource = 'ITEM_DEF' | 'IMPACT_RATING' | 'THREAT_DERIVED' | 'CATALOGUE'

/** Cybersecurity property of an asset [RQ-15-02] with its context on the asset [WP-15-02]. */
export interface AssetProperty extends Versioned {
  property: CiaProperty
  description: string | null
  /** The backend record of the property; the mock assets have none. */
  id?: string
}

/** Properties assessed as not relevant, with the reason (may be empty in a draft). Neither declared nor listed: unassessed. */
export type ExcludedProperties = Partial<Record<CiaProperty, string>>

export interface Asset extends Versioned {
  id: string
  item_definition_id: string
  /** Display ID such as A-01; not in the DB schema yet. */
  code: string
  name: string
  description: string | null
  identification_source: IdentificationSource | null
  /** Declared properties, in C / I / A order. */
  properties: AssetProperty[]
  excluded?: ExcludedProperties
}

/** PATCH body: only the given fields change; `properties` replaces all declared properties. */
export type PatchAssetBody = Partial<Pick<Asset, 'name' | 'description' | 'identification_source' | 'properties' | 'excluded'>>

/** Linked elements of an asset. Threat scenarios reach an asset only through its damage scenarios. */
export interface AssetRelations {
  /** Damage scenarios that the loss of a property of this asset leads to (RQ-15-02). */
  damageScenarios: (EntityRef & { linkedProperties: CiaProperty[] })[]
  /** Threat scenarios linked to those damage scenarios. */
  threatScenarios: (EntityRef & {
    /** Properties of this asset the threat scenario targets (RQ-15-03); empty if it affects the asset only via damage. */
    targetedProperties: CiaProperty[]
    /** The damage scenarios of this asset it leads to. */
    damageScenarioIds: string[]
  })[]
}
