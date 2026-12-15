import type { EntityType } from './tree'

export interface AttachmentOwner { type: EntityType; id: string }
export interface Attachment {
  id: string
  projectId: string
  owner: AttachmentOwner
  name: string
  type: string
  size: number
  uploadedBy: string
  uploadedAt: string
}
export interface AttachmentService {
  list(projectId: string): Promise<Attachment[]>
  upload(projectId: string, owner: AttachmentOwner, file: File, uploadedBy: string, onProgress?: (percent: number) => void): Promise<Attachment>
  download(projectId: string, id: string): Promise<Blob>
  delete(projectId: string, id: string): Promise<void>
}
