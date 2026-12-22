import { showToast } from '@/components/toast/showToast'
import type { TFunction } from 'i18next'
import { useTranslation } from 'react-i18next'
import { useState } from 'react'
import { Trash2 } from 'lucide-react'
import { useNavigate } from 'react-router-dom'
import {
  AlertDialog,
  AlertDialogAction,
  AlertDialogCancel,
  AlertDialogContent,
  AlertDialogDescription,
  AlertDialogFooter,
  AlertDialogHeader,
  AlertDialogTitle,
  AlertDialogTrigger,
} from '@/components/ui/alert-dialog'
import { Button } from '@/components/ui/button'
import type { ItemDefinition } from '../../api/models/item'
import { canShowElements } from '../../api/projectFeatures'
import type { EntityType, TreeNode } from '../../api/models/tree'
import { useDeleteItem, useItem, useItemChildren, useItemUnassigned } from '../../api/queries/items'
import { ENTITY_TYPES } from '../workspace/entities'
import { isVersionConflict } from '../../api/versions'
import { AFTER_DELETE } from '../workspace/leaveForm'

/** Each element once by type and id, also when the tree shows it below several parents. */
function collectElements(nodes: readonly TreeNode[], found = new Map<string, TreeNode>()) {
  for (const node of nodes) {
    found.set(`${node.type}/${node.id}`, node)
    collectElements(node.children ?? [], found)
  }
  return found
}

/** Count of one type with its plural, e.g. "4 assets"; literal keys so the localization check sees them. */
function countOf(t: TFunction, type: EntityType, count: number) {
  switch (type) {
    case 'items': return t('ui:itemCount', { count })
    case 'assets': return t('ui:assetCount', { count })
    case 'damage-scenarios': return t('ui:damageScenarioCount', { count })
    case 'threat-scenarios': return t('ui:threatScenarioCount', { count })
    case 'attack-paths': return t('ui:attackPathCount', { count })
  }
}

/** What is deleted along with the item by type, e.g. "4 assets and 1 damage scenario"; types it does not have are left out. */
function deletedWithItem(t: TFunction, language: string, elements: readonly TreeNode[]) {
  const counts = (Object.keys(ENTITY_TYPES) as EntityType[]).flatMap((type) => {
    const count = elements.filter((node) => node.type === type).length
    return count > 0 ? [countOf(t, type, count)] : []
  })
  return counts.length > 0 ? t('ui:deleteItemChildren', { elements: new Intl.ListFormat(language).format(counts) }) : ''
}

interface DeleteItemDialogProps {
  projectId: string
  /** Without a version, e.g. from the tree, the dialog loads the item for it when it opens. */
  item: Pick<ItemDefinition, 'id' | 'name'> & Partial<Pick<ItemDefinition, 'version'>>
  /** Opens the dialog from elsewhere, e.g. the delete zone of the tree; without it the dialog has its own button. */
  open?: boolean
  onOpenChange?: (open: boolean) => void
  /** Replaces going to the project page after the item is deleted. */
  onDeleted?: () => void
}

/** Confirmation before deleting an item; not in the wireframes, built from the shadcn AlertDialog. */
export function DeleteItemDialog({ projectId, item, open: controlledOpen, onOpenChange, onDeleted }: DeleteItemDialogProps) {
  const { t, i18n } = useTranslation()
  const [ownOpen, setOwnOpen] = useState(false)
  const open = controlledOpen ?? ownOpen
  // The version shown when the dialog opened is sent along, so a change by someone else in the meantime is reported, not deleted.
  const [shownVersion, setShownVersion] = useState(open ? item.version : undefined)
  // The tree knows no record versions; the item is loaded for it then.
  const loadedItem = useItem(projectId, item.id, { enabled: open && shownVersion === undefined })
  // The version as first loaded, so a refetch meanwhile does not change the version that is deleted.
  if (open && shownVersion === undefined && loadedItem.data?.version !== undefined) setShownVersion(loadedItem.data.version)
  function setOpen(next: boolean) {
    setShownVersion(next ? item.version : undefined)
    if (onOpenChange) onOpenChange(next)
    else setOwnOpen(next)
  }
  const navigate = useNavigate()
  // The warning must name what is deleted, so the action waits for the counts. They are loaded
  // separately because the tree shows a failed request as an item with nothing below it.
  const children = useItemChildren(projectId, item.id, { enabled: open })
  // Unassigned elements belong to the item as well and are deleted with it.
  const unassigned = useItemUnassigned(projectId, item.id, { enabled: open })
  const deleteItem = useDeleteItem(projectId, item.id)

  // Projects from the backend can have elements below the item of types the frontend does not load yet; they are deleted too.
  const knowsContent = (Object.keys(ENTITY_TYPES) as EntityType[]).every((type) => canShowElements(projectId, type))
  const elements = [...collectElements([...(children.data ?? []), ...(unassigned.data ?? [])]).values()]
  const loaded = children.isSuccess && unassigned.isSuccess && (shownVersion !== undefined || loadedItem.isSuccess)

  function handleDelete() {
    deleteItem.mutate(shownVersion, {
      onSuccess: () => {
        showToast({ tone: 'success', title: t('feedback.elementDeleted', { name: item.name }) })
        setOpen(false)
        if (onDeleted) onDeleted()
        else navigate(`/projects/${projectId}`, AFTER_DELETE)
      },
    })
  }

  return (
    <AlertDialog
      open={open}
      onOpenChange={(next) => {
        if (deleteItem.isPending) return
        deleteItem.reset()
        setOpen(next)
      }}
    >
      {controlledOpen === undefined && (
        <AlertDialogTrigger asChild>
          <Button variant="destructive" size="sm">
            <Trash2 aria-hidden="true" />
            {t('ui:deleteItem')}
          </Button>
        </AlertDialogTrigger>
      )}
      <AlertDialogContent>
        <AlertDialogHeader>
          <AlertDialogTitle>{t('ui:deleteItemTitle', { name: item.name })}</AlertDialogTitle>
          <AlertDialogDescription>
            {!knowsContent
              ? t('ui:deleteItemContentUnknown')
              : /* Counts from only one of the two requests would leave out part of what is deleted. */
                loaded && deletedWithItem(t, i18n.resolvedLanguage ?? 'en', elements)}
            {t('ui:cannotUndo')}
          </AlertDialogDescription>
        </AlertDialogHeader>
        {(children.isError || unassigned.isError || loadedItem.isError) && (
          <div className="flex items-center justify-between gap-2">
            <p role="alert" className="text-sm text-destructive">
              {t('ui:loadChildrenError')}
            </p>
            <Button
              variant="outline"
              size="sm"
              onClick={() => {
                if (children.isError) void children.refetch()
                if (unassigned.isError) void unassigned.refetch()
                if (loadedItem.isError) void loadedItem.refetch()
              }}
            >
              {t('ui:retry')}
            </Button>
          </div>
        )}
        {deleteItem.isError && (
          <p role="alert" className="text-sm text-destructive">
            {t(isVersionConflict(deleteItem.error) ? 'ui:recordVersionConflict' : 'ui:deleteItemError')}
          </p>
        )}
        <AlertDialogFooter>
          <AlertDialogCancel>{t('ui:cancel')}</AlertDialogCancel>
          <AlertDialogAction
            variant="destructive"
            disabled={!loaded || deleteItem.isPending}
            onClick={(event) => {
              // Keep the dialog open until the request finished.
              event.preventDefault()
              handleDelete()
            }}
          >
            {t('ui:deleteItem')}
          </AlertDialogAction>
        </AlertDialogFooter>
      </AlertDialogContent>
    </AlertDialog>
  )
}
