import { AttachmentUploadContext, type AttachmentTarget } from './attachmentUploadContext'
import { validateAttachment } from '../../api/attachmentValidation'
import { ApiError } from '../../api/errors'
import { useEffect, useRef, useState, type ReactNode } from 'react'
import { useQueryClient } from '@tanstack/react-query'
import { useTranslation } from 'react-i18next'
import { X } from 'lucide-react'
import { Button } from '@/components/ui/button'
import { useApi } from '../../api/ApiProvider'
import { attachmentKey } from '../../api/queries/attachments'
import { useProjectAccess } from '../../api/queries/projects'
import { useSessionMutation } from '../../api/queries/session'
import { useAuth } from '../../auth/useAuth'

interface UploadTask {
  id: string; target: AttachmentTarget; file: File
  status: 'queued' | 'uploading' | 'done' | 'error'
  percent?: number; error?: string
}
export function AttachmentUploads({ projectId, children }: { projectId: string; children: ReactNode }) {
  const { t } = useTranslation()
  const { attachments } = useApi()
  const { user } = useAuth()
  const { canEdit } = useProjectAccess(projectId)
  const cache = useQueryClient()
  const [tasks, setTasks] = useState<UploadTask[]>([])
  const alive = useRef(true)
  useEffect(() => { alive.current = true; return () => { alive.current = false } }, [])
  function update(id: string, patch: Partial<UploadTask>) {
    if (alive.current) setTasks((current) => current.map((task) => task.id === id ? { ...task, ...patch } : task))
  }
  const upload = useSessionMutation({
    mutationFn: (task: UploadTask) => {
      update(task.id, { status: 'uploading' })
      return attachments.upload(projectId, { type: task.target.type, id: task.target.id }, task.file, user?.name || t('ui:attachments.currentUser'), (percent) => update(task.id, { percent }))
    },
    onSuccess: (_file, task) => {
      update(task.id, { status: 'done', percent: 100 })
      return cache.invalidateQueries({ queryKey: attachmentKey(projectId) })
    },
    onError: (error, task) => {
      const status = error instanceof ApiError ? error.status : undefined
      const message = status === 413 ? 'fileDrop.tooLarge' : status === 415 ? 'fileDrop.invalidType' : status === 401 || status === 403 ? 'attachments.permissionError' : 'attachments.uploadError'
      update(task.id, { status: 'error', error: `ui:${message}` })
    },
  })
  function enqueue(target: AttachmentTarget, files: File[]) {
    if (!canEdit) return
    const next = files.map((file): UploadTask => {
      const invalid = validateAttachment(file)
      const error = invalid ? `ui:fileDrop.${invalid}` : undefined
      return { id: crypto.randomUUID(), file, target: { ...target }, status: error ? 'error' : 'queued', error }
    })
    setTasks((current) => [...current, ...next])
    for (const task of next) if (!task.error) void upload.mutateAsync(task).catch(() => { /* Each file retains its own error. */ })
  }
  return <AttachmentUploadContext.Provider value={{ canEdit, enqueue }}>
    {children}
    {tasks.length > 0 && <section aria-label={t('ui:fileDrop.uploads')} className="fixed right-3 bottom-3 z-50 max-h-[45dvh] w-80 max-w-[calc(100vw-1.5rem)] overflow-y-auto rounded-lg border bg-background p-3 shadow-lg">
      <div className="mb-2 flex items-center justify-between gap-2"><h2 className="text-sm font-semibold">{t('ui:fileDrop.uploads')}</h2><Button size="icon-sm" variant="ghost" aria-label={t('ui:fileDrop.dismiss')} disabled={tasks.some((task) => task.status === 'queued' || task.status === 'uploading')} onClick={() => setTasks([])}><X aria-hidden="true" /></Button></div>
      <ul className="space-y-3">{tasks.map((task) => <li key={task.id} className="min-w-0 text-xs">
        <p className="wrap-anywhere font-medium">{task.file.name}</p>
        <p className="wrap-anywhere text-muted-foreground">{t('ui:fileDrop.destination', { name: task.target.name })}</p>
        {task.status === 'uploading' && <progress className="mt-1 h-1 w-full" max={100} value={task.percent} aria-label={t('ui:fileDrop.progress', { name: task.file.name })} />}
        <p role={task.status === 'error' ? 'alert' : 'status'} className={task.status === 'error' ? 'text-destructive' : 'text-muted-foreground'}>{t(task.error ?? `ui:fileDrop.${task.status}`)}</p>
      </li>)}</ul>
    </section>}
  </AttachmentUploadContext.Provider>
}
