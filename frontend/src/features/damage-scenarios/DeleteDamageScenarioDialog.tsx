import { showToast } from '@/components/toast/showToast'
import { isVersionConflict } from '../../api/versions'
import { useTranslation } from 'react-i18next'
import { useState } from 'react'
import { useNavigate } from 'react-router-dom'
import { Trash2 } from 'lucide-react'
import { Button } from '@/components/ui/button'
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
import type { DamageScenario } from '../../api/models/damageScenario'
import { useDeleteDamageScenario } from '../../api/queries/items'
import { AFTER_DELETE } from '../workspace/leaveForm'

export function DeleteDamageScenarioDialog({ projectId, scenario }: { projectId: string; scenario: DamageScenario }) {
  const { t } = useTranslation()
  const [open, setOpen] = useState(false)
  const remove = useDeleteDamageScenario(projectId, scenario.id, scenario.version)
  const navigate = useNavigate()
  return (
    <AlertDialog
      open={open}
      onOpenChange={(value) => {
        if (remove.isPending) return
        remove.reset()
        setOpen(value)
      }}
    >
      <AlertDialogTrigger asChild>
        <Button variant="destructive" size="sm">
          <Trash2 aria-hidden="true" />
          {t('ui:deleteDamageScenario')}
        </Button>
      </AlertDialogTrigger>
      <AlertDialogContent>
        <AlertDialogHeader>
          <AlertDialogTitle>{t('ui:deleteDamageScenarioTitle', { name: scenario.title })}</AlertDialogTitle>
          <AlertDialogDescription>{t('ui:deleteDamageScenarioWarning')}</AlertDialogDescription>
        </AlertDialogHeader>
        {remove.isError && <p role="alert">{t(isVersionConflict(remove.error) ? 'ui:concurrentChange' : 'ui:deleteDamageScenarioError')}</p>}
        <AlertDialogFooter>
          <AlertDialogCancel disabled={remove.isPending}>{t('ui:cancel')}</AlertDialogCancel>
          <AlertDialogAction
            disabled={remove.isPending}
            variant="destructive"
            onClick={(event) => {
              event.preventDefault()
              remove.mutate(undefined, {
                onSuccess: () => {
                  showToast({ tone: 'success', title: t('feedback.elementDeleted', { name: scenario.title }) })
                  navigate(`/projects/${projectId}/items/${scenario.item_definition_id}`, AFTER_DELETE)
                },
              })
            }}
          >
            {t('ui:deleteDamageScenario')}
          </AlertDialogAction>
        </AlertDialogFooter>
      </AlertDialogContent>
    </AlertDialog>
  )
}
