import type { TFunction } from 'i18next'
import { useTranslation } from 'react-i18next'
import {
  AlertDialog,
  AlertDialogAction,
  AlertDialogCancel,
  AlertDialogContent,
  AlertDialogDescription,
  AlertDialogFooter,
  AlertDialogHeader,
  AlertDialogTitle,
} from '@/components/ui/alert-dialog'
import { Button } from '@/components/ui/button'
import { useDeleteElement, useElementVersion, type ElementRef } from '../../api/queries/deleteElement'
import { isVersionConflict } from '../../api/versions'
import { entityTitle } from './entities'

/** The same texts as on the page of the element; literal keys so the localization check sees them. */
function textsOf(t: TFunction, type: ElementRef['type']) {
  switch (type) {
    case 'assets':
      return { action: t('ui:deleteAsset'), warning: t('ui:deleteAssetLinks') + t('ui:cannotUndo'), error: t('ui:deleteAssetError') }
    case 'damage-scenarios':
      return { action: t('ui:deleteDamageScenario'), warning: t('ui:deleteDamageScenarioWarning'), error: t('ui:deleteDamageScenarioError') }
    case 'threat-scenarios':
      return { action: t('ui:deleteThreatScenario'), warning: t('ui:deleteThreatScenarioLinks') + t('ui:cannotUndo'), error: t('ui:deleteThreatScenarioError') }
    case 'attack-paths':
      return { action: t('ui:attackPathApi.delete'), warning: t('ui:attackPathApi.deleteDescription'), error: t('ui:attackPathApi.deleteError') }
  }
}

interface DeleteElementDialogProps {
  projectId: string
  element: ElementRef
  /** The name in the tree, shown until the element is loaded. */
  name: string
  /** How many elements it is linked to as a child; the tree shows it below each of them. */
  parentCount: number
  onClose: () => void
  onDeleted: () => void
}

/** Confirmation after dropping an element below an item on the delete zone of the tree; items have `DeleteItemDialog`. */
export function DeleteElementDialog({ projectId, element, name, parentCount, onClose, onDeleted }: DeleteElementDialogProps) {
  const { t } = useTranslation()
  const texts = textsOf(t, element.type)
  const loaded = useElementVersion(projectId, element)
  const remove = useDeleteElement(projectId, element)
  const conflict = isVersionConflict(remove.error)

  /** Loads the current version after a conflict, so the user can check its name and confirm again. */
  function reload() {
    remove.reset()
    void loaded.refetch()
  }

  return (
    <AlertDialog open onOpenChange={() => { if (!remove.isPending) onClose() }}>
      <AlertDialogContent>
        <AlertDialogHeader>
          <AlertDialogTitle>{t('ui:deleteItemTitle', { name: loaded.data ? entityTitle(loaded.data) : name })}</AlertDialogTitle>
          <AlertDialogDescription>
            {parentCount > 1 && t('ui:deleteSharedElement', { parents: parentCount })}
            {texts.warning}
          </AlertDialogDescription>
        </AlertDialogHeader>
        {loaded.isError && (
          <div className="flex items-center justify-between gap-2">
            <p role="alert" className="text-sm text-destructive">{t('ui:loadElementError')}</p>
            <Button variant="outline" size="sm" onClick={() => void loaded.refetch()}>{t('ui:retry')}</Button>
          </div>
        )}
        {remove.isError && (
          <div className="flex items-center justify-between gap-2">
            <p role="alert" className="text-sm text-destructive">{conflict ? t('ui:deleteElementConflict') : texts.error}</p>
            {conflict && <Button variant="outline" size="sm" onClick={reload}>{t('ui:reload')}</Button>}
          </div>
        )}
        <AlertDialogFooter>
          <AlertDialogCancel disabled={remove.isPending}>{t('ui:cancel')}</AlertDialogCancel>
          <AlertDialogAction
            variant="destructive"
            disabled={!loaded.isSuccess || loaded.isFetching || conflict || remove.isPending}
            onClick={(event) => {
              // Keep the dialog open until the request finished.
              event.preventDefault()
              remove.mutate(loaded.data?.version, { onSuccess: () => { onClose(); onDeleted() } })
            }}
          >
            {texts.action}
          </AlertDialogAction>
        </AlertDialogFooter>
      </AlertDialogContent>
    </AlertDialog>
  )
}
