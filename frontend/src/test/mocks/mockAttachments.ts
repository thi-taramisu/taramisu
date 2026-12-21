import { ApiError } from '@/api/errors'
import type { Attachment, AttachmentService } from '@/api/models/attachment'

const copy = (attachment: Attachment) => ({ ...attachment, owner: { ...attachment.owner } })

/** Session-local prototype (#496). No backend requests, file URLs or browser storage. */
export function createMockAttachments(withExamples = true): AttachmentService {
  const files = new Map<string, { attachment: Attachment; content: Blob }>()
  if (withExamples) {
    for (const [id, type, ownerId, name, text] of [
      ['example-item-file', 'items', 'i-01', 'item-scope.txt', 'Example scope notes for the Headlamp system.'],
      ['example-asset-file', 'assets', 'a-01', 'asset-notes.txt', 'Example notes for the Headlamp on/off command.'],
    ] as const) {
      const content = new Blob([text], { type: 'text/plain' })
      files.set(id, { content, attachment: { id, projectId: 'headlamp', owner: { type, id: ownerId }, name, type: content.type, size: content.size, uploadedBy: 'Example author', uploadedAt: '2026-12-01T10:00:00Z' } })
    }
  }
  function find(projectId: string, id: string) {
    const entry = files.get(id)
    if (!entry || entry.attachment.projectId !== projectId) throw new ApiError(404, 'Attachment not found')
    return entry
  }
  return {
    list: async (projectId) => [...files.values()].filter(({ attachment }) => attachment.projectId === projectId).map(({ attachment }) => copy(attachment)),
    upload: async (projectId, owner, file, uploadedBy, onProgress) => {
      onProgress?.(0)
      const attachment: Attachment = { id: crypto.randomUUID(), projectId, owner: { ...owner }, name: file.name, type: file.type || 'application/octet-stream', size: file.size, uploadedBy, uploadedAt: new Date().toISOString() }
      files.set(attachment.id, { attachment, content: file.slice() })
      onProgress?.(100)
      return copy(attachment)
    },
    download: async (projectId, id) => find(projectId, id).content,
    delete: async (projectId, id) => { find(projectId, id); files.delete(id) },
  }
}
