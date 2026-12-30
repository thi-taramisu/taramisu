import { createContext, useContext } from 'react'
import type { AttachmentOwner } from '../../api/models/attachment'

export interface AttachmentTarget extends AttachmentOwner { name: string }
interface UploadContext { canEdit: boolean; enqueue: (target: AttachmentTarget, files: File[]) => void }
export const AttachmentUploadContext = createContext<UploadContext>({ canEdit: false, enqueue: () => {} })
export const useAttachmentUploads = () => useContext(AttachmentUploadContext)
