import { useTranslation } from 'react-i18next'
import { useId, useState } from 'react'
import { Link } from 'react-router-dom'
import { Checkbox } from '@/components/ui/checkbox'
import type { CiaProperty } from '../../api/models/asset'
import { useCreateAsset, useItemAssets, useProjectTree } from '../../api/queries/items'
import { ChoiceCard } from '../workspace/ChoiceCard'
import { CreateElementDialog } from '../workspace/CreateElementDialog'
import { entityPath, formatEntityId } from '../workspace/entities'
import { ItemSelectField } from '../workspace/ItemSelectField'
import { usePageContext } from '../workspace/usePageContext'
import { CIA_PROPERTIES, propertyExample } from './ciaProperties'
import { findSimilarAsset } from './similarAsset'

interface CreateAssetDialogProps {
  projectId: string
  open: boolean
  onOpenChange: (open: boolean) => void
  returnFocusTo?: HTMLButtonElement | null
  /** Fixes the owning item, e.g. on the item's Assets tab. */
  lockedItemId?: string
}

/**
 * "+ New → Asset" wireframe: only the name is required, the rest follows on the asset page. Starts with the
 * item of the current page and points out a similar existing asset to avoid duplicates.
 */
export function CreateAssetDialog({ projectId, open, onOpenChange, returnFocusTo, lockedItemId }: CreateAssetDialogProps) {
  const { t } = useTranslation()
  const id = useId()
  const tree = useProjectTree(projectId)
  const items = (tree.data ?? []).filter((node) => node.type === 'items')
  const context = usePageContext(items)
  // Only the user's choice is stored, so a default that arrives later (the tree loads after opening) still applies.
  const [chosenItemId, setChosenItemId] = useState<string>()
  const itemId = lockedItemId ?? chosenItemId ?? context.itemId
  const [submittedWithoutItem, setSubmittedWithoutItem] = useState(false)
  const itemError = submittedWithoutItem && !itemId
    ? t(tree.isPending ? 'ui:itemsLoading' : tree.isError ? 'ui:loadItemsError' : 'ui:itemRequired')
    : undefined
  const [properties, setProperties] = useState<CiaProperty[]>([])
  const [name, setName] = useState('')
  const { data: assets } = useItemAssets(projectId, itemId)
  const createAsset = useCreateAsset(projectId)
  const similar = assets && findSimilarAsset(name, assets)

  async function create(trimmedName: string) {
    if (!itemId) {
      setSubmittedWithoutItem(true)
      return
    }
    const asset = await createAsset.mutateAsync({
      itemId,
      // Kept in C / I / A order, whatever order they were ticked in.
      asset: { name: trimmedName, properties: CIA_PROPERTIES.map((p) => p.value).filter((p) => properties.includes(p)) },
    })
    return { name: `${formatEntityId(asset.code)} ${asset.name}`, path: entityPath(projectId, 'assets', asset.id) }
  }

  return (
    <CreateElementDialog
      type="assets"
      title={t('ui:assetPage.newAsset')}
      open={open}
      onOpenChange={onOpenChange}
      returnFocusTo={returnFocusTo}
      namePlaceholder={t('ui:assetPage.createNamePlaceholder')}
      hint={t('ui:assetPage.treeHint')}
      errorMessage={t('ui:assetPage.createError')}
      onCreate={create}
      onNameChange={setName}
      onReset={() => {
        setChosenItemId(undefined)
        setSubmittedWithoutItem(false)
        setProperties([])
      }}
    >
      {similar && (
        <p className="-mt-2 text-sm text-muted-foreground">
          {t('ui:assetPage.similarExisting')}{' '}
          <Link to={entityPath(projectId, 'assets', similar.id)} onClick={() => onOpenChange(false)} className="underline">
            {formatEntityId(similar.code)} {similar.name}
          </Link>
        </p>
      )}
      <ItemSelectField projectId={projectId} value={itemId} locked={Boolean(lockedItemId)} onChange={setChosenItemId} error={itemError} />
      <fieldset aria-describedby={`${id}-properties-hint`} className="grid gap-2">
        <legend className="mb-2 text-sm font-medium">{t('ui:cybersecurityProperties')}</legend>
        <p id={`${id}-properties-hint`} className="text-xs text-muted-foreground">
          {t('ui:assetPage.propertiesExplanation')}
        </p>
        <div className="grid gap-3 sm:grid-cols-3">
          {CIA_PROPERTIES.map(({ value, label, hint, example }) => (
            <ChoiceCard
              key={value}
              controlId={`${id}-${value}`}
              badge={value}
              title={t(label)}
              hint={t(hint)}
              hintId={`${id}-${value}-hint`}
              help={propertyExample(t, label, example)}
              control={
                <Checkbox
                  id={`${id}-${value}`}
                  checked={properties.includes(value)}
                  aria-describedby={`${id}-${value}-hint`}
                  onCheckedChange={(checked) => setProperties((prev) => (checked === true ? [...prev, value] : prev.filter((p) => p !== value)))}
                />
              }
            />
          ))}
        </div>
      </fieldset>
    </CreateElementDialog>
  )
}
