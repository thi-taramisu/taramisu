import { Download, FileText, Trash2 } from 'lucide-react'
import { useTranslation } from 'react-i18next'
import { Button } from '@/components/ui/button'
import type { Attachment } from '../../api/models/attachment'

export function AttachmentList({ files, canEdit, busy, onDownload, onDelete }: {
  files: Attachment[]; canEdit: boolean; busy: boolean
  onDownload: (file: Attachment) => void; onDelete: (file: Attachment) => void
}) {
  const { t, i18n } = useTranslation()
  return <ul className="space-y-2">
    {files.map((file) => <li key={file.id} className="min-w-0 rounded-lg border p-3">
      <div className="flex items-start gap-2">
        <FileText aria-hidden="true" className="mt-0.5 size-4 shrink-0 text-muted-foreground" />
        <div className="min-w-0 flex-1">
          <p className="wrap-anywhere text-sm font-medium">{file.name}</p>
          <p className="wrap-anywhere text-xs text-muted-foreground">{file.type} · {new Intl.NumberFormat(i18n.language, { style: 'unit', unit: file.size < 1024 ? 'byte' : 'kilobyte', maximumFractionDigits: 1 }).format(file.size < 1024 ? file.size : file.size / 1024)}</p>
          {file.uploadedBy && <p className="mt-1 wrap-anywhere text-xs text-muted-foreground">{t('ui:attachments.uploadedBy', { name: file.uploadedBy })}</p>}
          <time dateTime={file.uploadedAt} className="text-xs text-muted-foreground">{new Intl.DateTimeFormat(i18n.language, { dateStyle: 'medium', timeStyle: 'short' }).format(new Date(file.uploadedAt))}</time>
        </div>
      </div>
      <div className="mt-2 flex flex-wrap justify-end gap-1">
        <Button size="sm" variant="ghost" disabled={busy} onClick={() => onDownload(file)} aria-label={t('ui:attachments.downloadNamed', { name: file.name })}><Download aria-hidden="true" />{t('ui:attachments.download')}</Button>
        {canEdit && <Button size="sm" variant="ghost" disabled={busy} onClick={() => onDelete(file)} aria-label={t('ui:attachments.deleteNamed', { name: file.name })}><Trash2 aria-hidden="true" />{t('ui:attachments.delete')}</Button>}
      </div>
    </li>)}
  </ul>
}
