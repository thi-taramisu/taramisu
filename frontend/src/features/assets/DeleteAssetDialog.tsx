import { showToast } from '@/components/toast/showToast'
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
import type { Asset } from '../../api/models/asset'
import { useDeleteAsset } from '../../api/queries/items'
import { isVersionConflict } from '../../api/versions'
import { entityPath } from '../workspace/entities'
import { AFTER_DELETE } from '../workspace/leaveForm'

/** Confirmation before deleting an asset, built like the one for items; returns to the asset's item. */
export function DeleteAssetDialog({ projectId, asset }: { projectId: string; asset: Asset }) {
  const { t } = useTranslation()
  // The asset as shown when the dialog opened, so a refetch meanwhile does not change the version that is deleted.
  const [deleteTarget, setDeleteTarget] = useState<Asset>()
  const open = deleteTarget !== undefined
  const navigate = useNavigate()
  const deleteAsset = useDeleteAsset(projectId, asset.id)

  return (
    <AlertDialog
      open={open}
      onOpenChange={(next) => {
        if (deleteAsset.isPending) return
        deleteAsset.reset()
        setDeleteTarget(next ? asset : undefined)
      }}
    >
      <AlertDialogTrigger asChild>
        <Button variant="destructive" size="sm">
          <Trash2 aria-hidden="true" />
          {t('ui:deleteAsset')}
        </Button>
      </AlertDialogTrigger>
      <AlertDialogContent>
        <AlertDialogHeader>
          <AlertDialogTitle>{t('ui:deleteAssetTitle', { name: (deleteTarget ?? asset).name })}</AlertDialogTitle>
          <AlertDialogDescription>
            {t('ui:deleteAssetLinks')}
            {t('ui:cannotUndo')}
          </AlertDialogDescription>
        </AlertDialogHeader>
        {deleteAsset.isError && (
          <p role="alert" className="text-sm text-destructive">
            {t(isVersionConflict(deleteAsset.error) ? 'ui:recordVersionConflict' : 'ui:deleteAssetError')}
          </p>
        )}
        <AlertDialogFooter>
          <AlertDialogCancel>{t('ui:cancel')}</AlertDialogCancel>
          <AlertDialogAction
            variant="destructive"
            disabled={deleteAsset.isPending}
            onClick={(event) => {
              // Keep the dialog open until the request finished.
              event.preventDefault()
              deleteAsset.mutate(deleteTarget?.version, {
                onSuccess: () => {
                  showToast({ tone: 'success', title: t('feedback.elementDeleted', { name: asset.name }) })
                  navigate(entityPath(projectId, 'items', asset.item_definition_id), AFTER_DELETE)
                },
              })
            }}
          >
            {t('ui:deleteAsset')}
          </AlertDialogAction>
        </AlertDialogFooter>
      </AlertDialogContent>
    </AlertDialog>
  )
}
