import { AttachmentDropZone } from './AttachmentDropZone'
import { useId, useRef, useState } from 'react'
import { useMatch } from 'react-router-dom'
import { FolderTree, List, Paperclip, Upload } from 'lucide-react'
import { useTranslation } from 'react-i18next'
import { Button } from '@/components/ui/button'
import { AlertDialog, AlertDialogAction, AlertDialogCancel, AlertDialogContent, AlertDialogDescription, AlertDialogFooter, AlertDialogHeader, AlertDialogTitle } from '@/components/ui/alert-dialog'
import { useApi } from '../../api/ApiProvider'
import type { Attachment } from '../../api/models/attachment'
import type { EntityType, TreeNode } from '../../api/models/tree'
import { useAttachments, useDeleteAttachment, useUploadAttachment } from '../../api/queries/attachments'
import { useProjectTree } from '../../api/queries/items'
import { useProjectAccess } from '../../api/queries/projects'
import { useSessionMutation } from '../../api/queries/session'
import { useAuth } from '../../auth/useAuth'
import { ENTITY_TYPES, entityTitle, findNode, nodesBelow } from '../workspace/entities'
import { AttachmentList } from './AttachmentList'

export function AttachmentsTab({ projectId }: { projectId: string }) {
  const { t } = useTranslation()
  const id = useId()
  const { attachments } = useApi()
  const { user } = useAuth()
  const route = useMatch('/projects/:projectId/:type/:entityId/*')?.params
  const tree = useProjectTree(projectId)
  const files = useAttachments(projectId)
  const { canEdit } = useProjectAccess(projectId)
  const [all, setAll] = useState(false)
  const [deleting, setDeleting] = useState<Attachment>()
  const upload = useUploadAttachment(projectId)
  const remove = useDeleteAttachment(projectId)
  const input = useRef<HTMLInputElement>(null)
  const selected = route?.type && Object.hasOwn(ENTITY_TYPES, route.type)
    ? findNode(route.type as EntityType, route.entityId ?? '', tree.data ?? []) : undefined
  const download = useSessionMutation({
    mutationFn: (file: Attachment) => attachments.download(projectId, file.id),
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
  const currentFiles = files.data?.filter((file) => file.owner.type === selected?.type && file.owner.id === selected.id) ?? []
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
  const branches = (tree.data ?? []).map(branch).filter(Boolean)

  return <AttachmentDropZone target={selected ? { type: selected.type, id: selected.id, name: entityTitle(selected) } : undefined}><section aria-label={t('metaSidebar.attachments')} className="space-y-4">
    <p className="text-xs text-muted-foreground">{t('ui:attachments.mockNotice')}</p>
    <fieldset className="flex flex-wrap gap-2"><legend className="sr-only">{t('ui:attachments.view')}</legend>
      <Button size="sm" variant={all ? 'outline' : 'secondary'} aria-pressed={!all} onClick={() => setAll(false)}><List aria-hidden="true" />{t('ui:attachments.selectedView')}</Button>
      <Button size="sm" variant={all ? 'secondary' : 'outline'} aria-pressed={all} onClick={() => setAll(true)}><FolderTree aria-hidden="true" />{t('ui:attachments.treeView')}</Button>
    </fieldset>
    {selected && <div className="space-y-2">
      <p className="wrap-anywhere text-sm font-medium">{t('ui:attachments.selectedElement', { name: entityTitle(selected) })}</p>
      {canEdit && <>
        <label htmlFor={id} className="sr-only">{t('ui:attachments.chooseFile')}</label>
        <input ref={input} id={id} type="file" className="sr-only" disabled={busy} onChange={(event) => {
          const file = event.currentTarget.files?.[0]
          event.currentTarget.value = ''
          if (file) upload.mutate({ owner: { type: selected.type, id: selected.id }, file, uploadedBy: user?.name || t('ui:attachments.currentUser') })
        }} />
        <Button size="sm" variant="outline" disabled={busy} onClick={() => { upload.reset(); input.current?.click() }}><Upload aria-hidden="true" />{t(upload.isPending ? 'ui:attachments.uploading' : 'ui:attachments.upload')}</Button>
      </>}
    </div>}
    {(files.isPending || tree.isPending) ? <output>{t('ui:loading')}</output> : (files.isError || tree.isError) ? <div className="space-y-2">
      <p role="alert" className="text-sm text-destructive">{t('ui:attachments.loadError')}</p>
      <Button size="sm" variant="outline" onClick={() => { void files.refetch(); void tree.refetch() }}>{t('ui:retry')}</Button>
    </div> : all ? (branches.length > 0 ? <ul aria-label={t('ui:attachments.projectTree')} className="space-y-4">{branches}</ul> : <EmptyState text={t('ui:attachments.projectEmpty')} />)
      : !selected ? <EmptyState text={t('ui:attachments.selectElement')} />
      : currentFiles.length > 0 ? <AttachmentList files={currentFiles} {...listProps} /> : <EmptyState text={t('ui:attachments.empty')} />}
    {upload.isError && <p role="alert" className="text-sm text-destructive">{t('ui:attachments.uploadError')}</p>}
    {upload.isSuccess && <output className="text-sm text-muted-foreground">{t('ui:attachments.uploaded')}</output>}
    {download.isError && <p role="alert" className="text-sm text-destructive">{t('ui:attachments.downloadError')}</p>}
    <AlertDialog open={Boolean(deleting)} onOpenChange={(open) => { if (!open && !remove.isPending) setDeleting(undefined) }}>
      <AlertDialogContent>
        <AlertDialogHeader><AlertDialogTitle>{t('ui:attachments.deleteTitle', { name: deleting?.name })}</AlertDialogTitle><AlertDialogDescription>{t('ui:attachments.deleteHint')}</AlertDialogDescription></AlertDialogHeader>
        {remove.isError && <p role="alert" className="text-sm text-destructive">{t('ui:attachments.deleteError')}</p>}
        <AlertDialogFooter><AlertDialogCancel disabled={remove.isPending}>{t('ui:cancel')}</AlertDialogCancel><AlertDialogAction variant="destructive" disabled={remove.isPending} onClick={(event) => { event.preventDefault(); if (deleting) remove.mutate(deleting.id, { onSuccess: () => setDeleting(undefined) }) }}>{t('ui:attachments.delete')}</AlertDialogAction></AlertDialogFooter>
      </AlertDialogContent>
    </AlertDialog>
  </section></AttachmentDropZone>
}

function EmptyState({ text }: { text: string }) {
  return <div className="flex flex-col items-center gap-2 rounded-lg border border-dashed p-4 text-center text-sm text-muted-foreground"><Paperclip aria-hidden="true" className="size-4" /><p>{text}</p></div>
}
