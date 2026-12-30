import { AttachmentDropZone } from './AttachmentDropZone'
import { validateAttachment } from '../../api/attachmentValidation'
import { ApiError } from '../../api/errors'
import { useId, useRef, useState } from 'react'
import { useMatch } from 'react-router-dom'
import { FolderTree, List, Paperclip, Upload } from 'lucide-react'
import { useTranslation } from 'react-i18next'
import { Button } from '@/components/ui/button'
import { AlertDialog, AlertDialogAction, AlertDialogCancel, AlertDialogContent, AlertDialogDescription, AlertDialogFooter, AlertDialogHeader, AlertDialogTitle } from '@/components/ui/alert-dialog'
import { useApi } from '../../api/ApiProvider'
import type { Attachment, AttachmentOwner } from '../../api/models/attachment'
import type { EntityType, TreeNode } from '../../api/models/tree'
import { useAttachments, useDeleteAttachment, useUploadAttachment } from '../../api/queries/attachments'
import { useProjectTree } from '../../api/queries/items'
import { useProjectAccess } from '../../api/queries/projects'
import { useSessionMutation } from '../../api/queries/session'
import { useAuth } from '../../auth/useAuth'
import { ENTITY_TYPES, entityTitle, findNode, nodesBelow } from '../workspace/entities'
import { AttachmentList } from './AttachmentList'

export function AttachmentsTab({ projectId }: { projectId: string }) {
  const route = useMatch('/projects/:projectId/:type/:entityId/*')?.params
  const [all, setAll] = useState(false)
  const ownerKey = route ? `${route.type}/${route.entityId}` : projectId
  return <OwnerAttachments key={ownerKey} projectId={projectId} route={route} all={all} setAll={setAll} />
}

function OwnerAttachments({ projectId, route, all, setAll }: {
  projectId: string
  route?: { type?: string; entityId?: string }
  all: boolean
  setAll: (all: boolean) => void
}) {
  const { t } = useTranslation()
  const id = useId()
  const { attachments } = useApi()
  const { user } = useAuth()
  const tree = useProjectTree(projectId)
  const { canEdit } = useProjectAccess(projectId)
  const [progress, setProgress] = useState<number>()
  const [validation, setValidation] = useState<string>()
  const [deleting, setDeleting] = useState<Attachment>()
  const upload = useUploadAttachment(projectId)
  const remove = useDeleteAttachment(projectId)
  const input = useRef<HTMLInputElement>(null)
  const selected = route?.type && Object.hasOwn(ENTITY_TYPES, route.type)
    ? findNode(route.type as EntityType, route.entityId ?? '', tree.data ?? []) : undefined
  const projectOwner: AttachmentOwner = { type: 'projects', id: projectId }
  const owner: AttachmentOwner | undefined = selected ? { type: selected.type, id: selected.id } : route ? undefined : projectOwner
  const owners = new Map<string, AttachmentOwner>()
  function collect(nodes: TreeNode[]) {
    for (const node of nodes) {
      const key = `${node.type}/${node.id}`
      if (owners.has(key)) continue
      owners.set(key, { type: node.type, id: node.id })
      collect(nodesBelow(node))
    }
  }
  if (all) collect(tree.data ?? [])
  const files = useAttachments(projectId, all ? [projectOwner, ...owners.values()] : owner ? [owner] : [])
  const download = useSessionMutation({
    mutationFn: (file: Attachment) => attachments.download(projectId, file.id, file.owner),
    onSuccess: (blob, file) => {
      const url = URL.createObjectURL(blob)
      const anchor = document.createElement('a')
      anchor.href = url
      anchor.download = file.name
      document.body.append(anchor)
      anchor.click()
      anchor.remove()
      window.setTimeout(() => URL.revokeObjectURL(url), 1000)
    },
  })
  const busy = upload.isPending || remove.isPending || download.isPending
  const listProps = {
    canEdit, busy,
    onDownload: (file: Attachment) => download.mutate(file),
    onDelete: (file: Attachment) => { remove.reset(); setDeleting(file) },
  }
  const currentFiles = files.data?.filter((file) => file.owner.type === owner?.type && file.owner.id === owner.id) ?? []
  const seen = new Set<string>()
  function branch(node: TreeNode): React.ReactNode {
    const key = `${node.type}/${node.id}`
    // Shared entities appear once, under their first hierarchy path.
    if (seen.has(key)) return null
    seen.add(key)
    const own = files.data?.filter((file) => file.owner.type === node.type && file.owner.id === node.id) ?? []
    const children = nodesBelow(node).map(branch).filter(Boolean)
    if (!own.length && !children.length) return null
    return <li key={key} className="min-w-0 space-y-2">
      <p className="wrap-anywhere text-sm font-medium">{t(`entities.${node.type}`)} · {entityTitle(node)}</p>
      {own.length > 0 && <AttachmentList files={own} {...listProps} />}
      {children.length > 0 && <ul className="space-y-3 border-l pl-3">{children}</ul>}
    </li>
  }
  const branches = all ? (tree.data ?? []).map(branch).filter(Boolean) : []
  const projectFiles = files.data?.filter((file) => file.owner.type === 'projects') ?? []
  const status = upload.error instanceof ApiError ? upload.error.status : undefined
  const uploadError = status === 413 ? 'tooLarge' : status === 415 ? 'invalidType' : status === 403 ? 'permissionError' : 'uploadError'

  return <AttachmentDropZone target={owner ? { ...owner, name: selected ? entityTitle(selected) : t('ui:attachments.projectFiles') } : undefined}><section aria-label={t('metaSidebar.attachments')} className="space-y-4">
    <fieldset className="flex flex-wrap gap-2"><legend className="sr-only">{t('ui:attachments.view')}</legend>
      <Button size="sm" variant={all ? 'outline' : 'secondary'} aria-pressed={!all} onClick={() => setAll(false)}><List aria-hidden="true" />{t('ui:attachments.selectedView')}</Button>
      <Button size="sm" variant={all ? 'secondary' : 'outline'} aria-pressed={all} onClick={() => setAll(true)}><FolderTree aria-hidden="true" />{t('ui:attachments.treeView')}</Button>
    </fieldset>
    {owner && <div className="space-y-2">
      <p className="wrap-anywhere text-sm font-medium">{t('ui:attachments.selectedElement', { name: selected ? entityTitle(selected) : t('ui:attachments.projectFiles') })}</p>
      {canEdit && <>
        <label htmlFor={id} className="sr-only">{t('ui:attachments.chooseFile')}</label>
        <input ref={input} id={id} type="file" accept=".pdf,.png,.jpeg,.jpg,.gif,.webp,.txt,application/pdf,image/png,image/jpeg,image/gif,image/webp,text/plain" className="sr-only" disabled={busy} onChange={(event) => {
          const file = event.currentTarget.files?.[0]
          event.currentTarget.value = ''
          if (!file) return
          upload.reset()
          setProgress(undefined)
          const error = validateAttachment(file)
          setValidation(error)
          if (!error) upload.mutate({ owner, file, uploadedBy: user?.name || t('ui:attachments.currentUser'), onProgress: setProgress })
        }} />
        <p className="text-xs text-muted-foreground">{t('ui:attachments.limits')}</p>
        <Button size="sm" variant="outline" disabled={busy} onClick={() => { upload.reset(); input.current?.click() }}><Upload aria-hidden="true" />{t(upload.isPending ? 'ui:attachments.uploading' : 'ui:attachments.upload')}</Button>
      </>}
    </div>}
    {(files.isPending || tree.isPending) ? <output>{t('ui:loading')}</output> : (files.isError || tree.isError) ? <div className="space-y-2">
      <p role="alert" className="text-sm text-destructive">{t('ui:attachments.loadError')}</p>
      <Button size="sm" variant="outline" onClick={() => { void files.refetch(); void tree.refetch() }}>{t('ui:retry')}</Button>
    </div> : all ? (branches.length > 0 || projectFiles.length > 0 ? <ul aria-label={t('ui:attachments.projectTree')} className="space-y-4">{projectFiles.length > 0 && <li><p className="text-sm font-medium">{t('ui:attachments.projectFiles')}</p><AttachmentList files={projectFiles} {...listProps} /></li>}{branches}</ul> : <EmptyState text={t('ui:attachments.projectEmpty')} />)
      : !owner ? <EmptyState text={t('ui:attachments.selectElement')} />
      : currentFiles.length > 0 ? <AttachmentList files={currentFiles} {...listProps} /> : <EmptyState text={t('ui:attachments.empty')} />}
    {upload.isPending && <progress className="w-full" max={100} value={progress} aria-label={t('ui:attachments.uploading')} />}
    {(validation || upload.isError) && <p role="alert" className="text-sm text-destructive">{t(`ui:attachments.${validation ?? uploadError}`)}</p>}
    {upload.isSuccess && <output className="text-sm text-muted-foreground">{t('ui:attachments.uploaded')}</output>}
    {download.isError && <p role="alert" className="text-sm text-destructive">{t('ui:attachments.downloadError')}</p>}
    <AlertDialog open={Boolean(deleting)} onOpenChange={(open) => { if (!open && !remove.isPending) setDeleting(undefined) }}>
      <AlertDialogContent>
        <AlertDialogHeader><AlertDialogTitle>{t('ui:attachments.deleteTitle', { name: deleting?.name })}</AlertDialogTitle><AlertDialogDescription>{t('ui:attachments.deleteHint')}</AlertDialogDescription></AlertDialogHeader>
        {remove.isError && <p role="alert" className="text-sm text-destructive">{t('ui:attachments.deleteError')}</p>}
        <AlertDialogFooter><AlertDialogCancel disabled={remove.isPending}>{t('ui:cancel')}</AlertDialogCancel><AlertDialogAction variant="destructive" disabled={remove.isPending} onClick={(event) => { event.preventDefault(); if (deleting) remove.mutate(deleting, { onSuccess: () => setDeleting(undefined) }) }}>{t('ui:attachments.delete')}</AlertDialogAction></AlertDialogFooter>
      </AlertDialogContent>
    </AlertDialog>
  </section></AttachmentDropZone>
}

function EmptyState({ text }: { text: string }) {
  return <div className="flex flex-col items-center gap-2 rounded-lg border border-dashed p-4 text-center text-sm text-muted-foreground"><Paperclip aria-hidden="true" className="size-4" /><p>{text}</p></div>
}
