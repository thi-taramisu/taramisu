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
import type { ThreatScenario } from '../../api/models/threatScenario'
import { useDeleteThreatScenario } from '../../api/queries/items'
import { isVersionConflict } from '../../api/versions'
import { entityPath } from '../workspace/entities'
import { AFTER_DELETE } from '../workspace/leaveForm'

/** Confirmation before deleting a threat scenario, built like the one for assets; returns to its item. */
export function DeleteThreatScenarioDialog({ projectId, scenario }: { projectId: string; scenario: ThreatScenario }) {
  const { t } = useTranslation()
  // The threat scenario as shown when the dialog opened, so a refetch meanwhile does not change the version that is deleted.
  const [deleteTarget, setDeleteTarget] = useState<ThreatScenario>()
  const open = deleteTarget !== undefined
  const navigate = useNavigate()
  const deleteScenario = useDeleteThreatScenario(projectId, scenario.id)

  return (
    <AlertDialog
      open={open}
      onOpenChange={(next) => {
        if (deleteScenario.isPending) return
        deleteScenario.reset()
        setDeleteTarget(next ? scenario : undefined)
      }}
    >
      <AlertDialogTrigger asChild>
        <Button variant="destructive" size="sm">
          <Trash2 aria-hidden="true" />
          {t('ui:deleteThreatScenario')}
        </Button>
      </AlertDialogTrigger>
      <AlertDialogContent>
        <AlertDialogHeader>
          <AlertDialogTitle>{t('ui:deleteThreatScenarioTitle', { name: (deleteTarget ?? scenario).title })}</AlertDialogTitle>
          <AlertDialogDescription>
            {t('ui:deleteThreatScenarioLinks')}
            {t('ui:cannotUndo')}
          </AlertDialogDescription>
        </AlertDialogHeader>
        {deleteScenario.isError && (
          <p role="alert" className="text-sm text-destructive">
            {t(isVersionConflict(deleteScenario.error) ? 'ui:recordVersionConflict' : 'ui:deleteThreatScenarioError')}
          </p>
        )}
        <AlertDialogFooter>
          <AlertDialogCancel>{t('ui:cancel')}</AlertDialogCancel>
          <AlertDialogAction
            variant="destructive"
            disabled={deleteScenario.isPending}
            onClick={(event) => {
              // Keep the dialog open until the request finished.
              event.preventDefault()
              deleteScenario.mutate(deleteTarget?.version, {
                onSuccess: () => {
                  showToast({ tone: 'success', title: t('feedback.elementDeleted', { name: scenario.title }) })
                  navigate(entityPath(projectId, 'items', scenario.item_definition_id), AFTER_DELETE)
                },
              })
            }}
          >
            {t('ui:deleteThreatScenario')}
          </AlertDialogAction>
        </AlertDialogFooter>
      </AlertDialogContent>
    </AlertDialog>
  )
}
