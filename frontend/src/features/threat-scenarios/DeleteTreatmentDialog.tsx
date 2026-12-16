import { useTranslation } from 'react-i18next'
import { showToast } from '@/components/toast/showToast'
import { AlertDialog, AlertDialogAction, AlertDialogCancel, AlertDialogContent, AlertDialogDescription, AlertDialogFooter, AlertDialogHeader, AlertDialogTitle } from '@/components/ui/alert-dialog'
import type { TreatmentDecision } from '../../api/models/threatScenario'
import { useDeleteTreatmentDecision } from '../../api/queries/treatment'
import { isVersionConflict } from '../../api/versions'

interface DeleteTreatmentDialogProps {
  projectId: string
  threatScenarioId: string
  /** As shown when the dialog opened, so a refresh meanwhile does not change the version that is deleted. */
  decision: TreatmentDecision
  onClose: () => void
  returnFocus: () => void
}

/** Confirmation before deleting a treatment decision; its risk is open again afterwards. */
export function DeleteTreatmentDialog({ projectId, threatScenarioId, decision, onClose, returnFocus }: DeleteTreatmentDialogProps) {
  const { t } = useTranslation()
  const remove = useDeleteTreatmentDecision(projectId, threatScenarioId)
  return (
    <AlertDialog open onOpenChange={(open) => { if (!open && !remove.isPending) onClose() }}>
      <AlertDialogContent onCloseAutoFocus={(event) => { event.preventDefault(); returnFocus() }}>
        <AlertDialogHeader>
          <AlertDialogTitle>{t('ui:treatment.deleteTitle')}</AlertDialogTitle>
          <AlertDialogDescription>{t('ui:treatment.deleteDescription')} {t('ui:cannotUndo')}</AlertDialogDescription>
        </AlertDialogHeader>
        {remove.isError && (
          <p role="alert" className="text-sm text-destructive">{t(isVersionConflict(remove.error) ? 'ui:treatment.conflict' : 'ui:treatment.deleteError')}</p>
        )}
        <AlertDialogFooter>
          <AlertDialogCancel disabled={remove.isPending}>{t('ui:cancel')}</AlertDialogCancel>
          <AlertDialogAction
            variant="destructive"
            disabled={remove.isPending}
            onClick={(event) => {
              // Keep the dialog open until the request finished.
              event.preventDefault()
              remove.mutate(decision, { onSuccess: () => { showToast({ tone: 'success', title: t('feedback.treatmentDeleted') }); onClose() } })
            }}
          >
            {t('ui:treatment.delete')}
          </AlertDialogAction>
        </AlertDialogFooter>
      </AlertDialogContent>
    </AlertDialog>
  )
}
