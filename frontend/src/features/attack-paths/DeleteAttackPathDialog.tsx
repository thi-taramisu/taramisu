import { showToast } from '@/components/toast/showToast'
import { useState } from 'react'
import { useTranslation } from 'react-i18next'
import { useNavigate } from 'react-router-dom'
import { Trash2 } from 'lucide-react'
import { AlertDialog, AlertDialogAction, AlertDialogCancel, AlertDialogContent, AlertDialogDescription, AlertDialogFooter, AlertDialogHeader, AlertDialogTitle, AlertDialogTrigger } from '@/components/ui/alert-dialog'
import { Button } from '@/components/ui/button'
import type { AttackPath } from '../../api/models/attackPath'
import { useDeleteAttackPath } from '../../api/queries/attackPaths'
import { isVersionConflict } from './writeErrors'
import { AFTER_DELETE } from '../workspace/leaveForm'

export function DeleteAttackPathDialog({ projectId, path }: { projectId: string; path: AttackPath }) {
  const { t } = useTranslation()
  const [open, setOpen] = useState(false)
  const [version, setVersion] = useState(path.version)
  const remove = useDeleteAttackPath(projectId, path.id, version)
  const navigate = useNavigate()
  return (
    <AlertDialog open={open} onOpenChange={(next) => {
      if (remove.isPending) return
      remove.reset()
      setVersion(path.version)
      setOpen(next)
    }}>
      <AlertDialogTrigger asChild><Button variant="destructive" size="sm"><Trash2 aria-hidden="true" />{t('ui:attackPathApi.delete')}</Button></AlertDialogTrigger>
      <AlertDialogContent>
        <AlertDialogHeader>
          <AlertDialogTitle>{t('ui:attackPathApi.deleteTitle', { name: path.title })}</AlertDialogTitle>
          <AlertDialogDescription>{t('ui:attackPathApi.deleteDescription')}</AlertDialogDescription>
        </AlertDialogHeader>
        {remove.isError && <p role="alert" className="text-sm text-destructive">{t(isVersionConflict(remove.error) ? 'ui:attackPathApi.conflict' : 'ui:attackPathApi.deleteError')}</p>}
        <AlertDialogFooter>
          <AlertDialogCancel disabled={remove.isPending}>{t('ui:cancel')}</AlertDialogCancel>
          <AlertDialogAction variant="destructive" disabled={remove.isPending} onClick={(event) => {
            event.preventDefault()
            remove.mutate(undefined, {
              onSuccess: () => {
                showToast({ tone: 'success', title: t('feedback.elementDeleted', { name: path.title }) })
                navigate(`/projects/${projectId}/items/${path.item_definition_id}`, AFTER_DELETE)
              },
            })
          }}>{t('ui:attackPathApi.delete')}</AlertDialogAction>
        </AlertDialogFooter>
      </AlertDialogContent>
    </AlertDialog>
  )
}
