import type { ReactNode } from 'react'
import { useTranslation } from 'react-i18next'
import type { AttachmentTarget } from './attachmentUploadContext'
import { useAttachmentDrop } from './useAttachmentDrop'

export function AttachmentDropZone({ target, children, className = '' }: { target?: AttachmentTarget; children: ReactNode; className?: string }) {
  const { t } = useTranslation()
  const drop = useAttachmentDrop(target)
  return <div data-file-drop-zone {...drop.props} data-file-drop={drop.over ? 'active' : undefined} className={`relative ${className} ${drop.over ? 'rounded-lg outline-2 -outline-offset-2 outline-primary' : ''}`}>
    {drop.over && <output className="pointer-events-none sticky block top-2 z-10 rounded-md border border-primary bg-background px-3 py-2 text-sm text-primary shadow-sm">{t('ui:fileDrop.hint', { name: target?.name })}</output>}
    {children}
  </div>
}
