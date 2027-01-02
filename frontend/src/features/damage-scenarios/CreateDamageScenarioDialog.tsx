import { useTranslation } from 'react-i18next'
import { useState } from 'react'
import { Button } from '@/components/ui/button'
import type { Asset, CiaProperty, ItemAsset } from '../../api/models/asset'
import type { DamageScenario, DamageScenarioBody } from '../../api/models/damageScenario'
import type { TreeNode } from '../../api/models/tree'
import { CreatedWithoutLinksError } from '../../api/errors'
import { useCreateDamageScenario, useItemAssets, useLinkCreatedDamageScenario, useProjectTree } from '../../api/queries/items'
import { AssetPropertyToggles } from '../assets/AssetPropertyToggles'
import { CreateElementDialog } from '../workspace/CreateElementDialog'
import { entityPath, formatEntityId } from '../workspace/entities'
import { ItemSelectField } from '../workspace/ItemSelectField'
import { LinkToField } from '../workspace/LinkToField'
import { usePageContext } from '../workspace/usePageContext'

interface AssetLink {
  assetId: string
  /** Linked properties of the asset; all of them until the user changes the selection. */
  properties?: CiaProperty[]
}

/** Item and asset of the page the dialog is opened on, used as the defaults. */
function useContextDefaults(items: TreeNode[], lockedItemId?: string): { itemId: string; links: AssetLink[] } {
  const { itemId, type, entityId } = usePageContext(items)
  return { itemId, links: type === 'assets' && (lockedItemId || itemId) ? [{ assetId: entityId }] : [] }
}

interface CreateDamageScenarioDialogProps {
  projectId: string
  open: boolean
  onOpenChange: (open: boolean) => void
  returnFocusTo?: HTMLElement | null
  initialName?: string
  /** Fixes the owning item, e.g. when the new damage scenario is linked to an element of that item. */
  lockedItemId?: string
  /** Asset chosen from the tree. Resolve its current properties before creating. */
  initialAssetId?: string
  /** Detail record for the asset whose Relations tab opened this dialog. */
  sourceAsset?: Pick<Asset, 'id' | 'item_definition_id' | 'name' | 'code' | 'properties'>
  /** Runs after creating, before the dialog goes on; rejecting keeps the dialog open, and trying again only repeats this step. */
  onCreated?: (scenario: DamageScenario) => Promise<unknown>
  /** Shown when `onCreated` rejects. */
  onCreatedError?: (scenario: DamageScenario) => string
}

/**
 * "+ New → Damage Scenario" wireframe: name, owning item and the asset properties whose compromise leads to it.
 * Defaults to the item and asset of the current page; without assets it is created in "Unassigned" of the item.
 */
export function CreateDamageScenarioDialog({ projectId, open, onOpenChange, returnFocusTo, initialName, lockedItemId, initialAssetId, sourceAsset, onCreated, onCreatedError }: CreateDamageScenarioDialogProps) {
  const { t } = useTranslation()
  const tree = useProjectTree(projectId)
  const items = (tree.data ?? []).filter((node) => node.type === 'items')
  const fixedItemId = sourceAsset?.item_definition_id ?? lockedItemId
  const defaults = useContextDefaults(items, fixedItemId)
  // Only the user's choices are stored, so defaults that arrive later (the tree loads after opening) still apply.
  const [chosenItemId, setChosenItemId] = useState<string>()
  const [chosenLinks, setChosenLinks] = useState<AssetLink[]>()
  const itemId = fixedItemId ?? chosenItemId ?? defaults.itemId
  const defaultAssetId = sourceAsset?.id ?? initialAssetId
  const links = chosenLinks ?? (defaultAssetId ? [{ assetId: defaultAssetId }] : defaults.links)
  const [linkError, setLinkError] = useState<{ kind: 'missing' } | { kind: 'property'; code?: string }>()
  // Create was tried without an item; the message is derived, so it goes away once the items are there.
  const [itemMissing, setItemMissing] = useState(false)
  const itemError = itemMissing && !itemId
    ? (tree.isPending ? 'ui:itemsLoading' : tree.isError ? 'ui:loadItemsError' : 'ui:itemRequired')
    : undefined
  const assetQuery = useItemAssets(projectId, itemId, { enabled: open && Boolean(itemId) })
  const listedAssets = assetQuery.data ?? []
  // The opened asset replaces its list entry, which can still lack a property that was just declared.
  const assets: Pick<ItemAsset, 'id' | 'name' | 'code' | 'properties'>[] = sourceAsset
    ? [...listedAssets.filter(({ id }) => id !== sourceAsset.id), { ...sourceAsset, properties: sourceAsset.properties.map(({ property }) => property) }]
    : listedAssets
  const createDamageScenario = useCreateDamageScenario(projectId)
  const linkCreated = useLinkCreatedDamageScenario(projectId)
  // Created, but its asset links (`links`) or `onCreated` failed; trying again must not create a second one with the same name.
  const [unfinished, setUnfinished] = useState<{ scenario: DamageScenario; links?: DamageScenarioBody['asset_properties'] }>()

  const linked = links.flatMap((link) => {
    const asset = assets.find((a) => a.id === link.assetId)
    return asset ? [{ asset, properties: link.properties ?? asset.properties }] : []
  })

  const missingLinks = linked.length !== links.length
  const linkErrorText = linkError?.kind === 'property'
    ? t('ui:propertyRequired', { code: linkError.code })
    : linkError?.kind === 'missing' && missingLinks
      ? t(assetQuery.isFetching ? 'ui:assetsLoading' : 'ui:unavailableAssetLinks')
      : undefined

  /** Undefined goes back to the default links. */
  function changeLinks(next: AssetLink[] | undefined) {
    setChosenLinks(next)
    setLinkError(undefined)
  }

  async function finish(scenario: DamageScenario) {
    try {
      await onCreated?.(scenario)
    } catch (error) {
      setUnfinished({ scenario })
      throw error
    }
    setUnfinished(undefined)
    return { name: scenario.title, path: `${entityPath(projectId, 'damage-scenarios', scenario.id)}?${new URLSearchParams({ itemId: scenario.item_definition_id })}` }
  }

  async function create(name: string) {
    if (unfinished) {
      const exists = !unfinished.links || await linkCreated.mutateAsync({ scenario: unfinished.scenario, links: unfinished.links })
      if (exists) return finish(unfinished.scenario)
      // It was removed after all, so it is created again below.
      setUnfinished(undefined)
    }
    // Without links nothing waits for the assets anymore, but the owning item still has to be known.
    if (!itemId) {
      setItemMissing(true)
      return undefined
    }
    // The chosen links only count once the assets are there; creating before would leave it unassigned by accident.
    if (missingLinks) {
      setLinkError({ kind: 'missing' })
      return undefined
    }
    const empty = linked.find((link) => link.properties.length === 0)
    if (empty) {
      setLinkError({ kind: 'property', code: formatEntityId(empty.asset.code) })
      return undefined
    }
    const assetProperties = linked.flatMap(({ asset, properties }) => properties.map((property) => ({ asset_id: asset.id, property })))
    let scenario: DamageScenario
    try {
      scenario = await createDamageScenario.mutateAsync({ item_definition_id: itemId, title: name, asset_properties: assetProperties })
    } catch (error) {
      if (error instanceof CreatedWithoutLinksError) setUnfinished({ scenario: error.created as DamageScenario, links: assetProperties })
      throw error
    }
    return finish(scenario)
  }

  return (
    <CreateElementDialog
      type="damage-scenarios"
      title={t('ui:newDamageScenario')}
      open={open}
      onOpenChange={onOpenChange}
      returnFocusTo={returnFocusTo}
      initialName={initialName}
      namePlaceholder={t('ui:damageNamePlaceholder')}
      // A pending or unavailable asset link still counts as a requested link.
      hint={
        !itemId && !tree.isPending
          ? t('ui:damageItemNeededHint')
          : links.length > 0
            ? t('ui:damageTreeHint')
            : t('ui:unassignedHint')
      }
      errorMessage={
        !unfinished
          ? t('ui:createDamageError')
          : unfinished.links
            ? t('ui:createdLinkError', { code: formatEntityId(unfinished.scenario.code) })
            : (onCreatedError?.(unfinished.scenario) ?? t('ui:createdNextStepError', { code: formatEntityId(unfinished.scenario.code) }))
      }
      locked={Boolean(unfinished)}
      onCreate={create}
      onReset={() => {
        setUnfinished(undefined)
        setItemMissing(false)
        setChosenItemId(undefined)
        changeLinks(undefined)
      }}
    >
      <ItemSelectField
        projectId={projectId}
        value={itemId}
        locked={Boolean(fixedItemId)}
        error={itemError && t(itemError)}
        onChange={(next) => {
          setChosenItemId(next)
          // Assets belong to one item, so its links do not carry over.
          changeLinks([])
        }}
      />
      <LinkToField
        elementLabel={t('entitiesInline.assets')}
        linked={linked.map(({ asset, properties }) => ({
          element: asset,
          details: (
            <AssetPropertyToggles
              asset={asset}
              selected={properties}
              onChange={(next) => changeLinks(links.map((link) => (link.assetId === asset.id ? { ...link, properties: next } : link)))}
            />
          ),
        }))}
        candidates={assets.filter((asset) => !links.some((link) => link.assetId === asset.id))}
        disabled={!itemId}
        loading={itemId && assetQuery.isPending ? t('ui:assetsLoading') : undefined}
        loadError={assetQuery.isError && !assetQuery.data ? t('ui:loadAssetsError') : undefined}
        onAdd={(asset) => changeLinks([...links, { assetId: asset.id }])}
        onRemove={(asset) => changeLinks(links.filter((link) => link.assetId !== asset.id))}
        error={linkErrorText}
      />
      {missingLinks && linkError?.kind === 'missing' && !assetQuery.isFetching && (
        <div className="flex flex-wrap gap-2">
          <Button type="button" size="sm" variant="outline" onClick={() => void assetQuery.refetch()}>{t('ui:retry')}</Button>
          <Button type="button" size="sm" variant="ghost" onClick={() => {
            changeLinks(links.filter((link) => linked.some(({ asset }) => asset.id === link.assetId)))
          }}>{t('ui:removeUnavailableLinks')}</Button>
        </div>
      )}
    </CreateElementDialog>
  )
}
