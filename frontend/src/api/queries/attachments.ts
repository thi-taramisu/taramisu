import { useQuery, useQueryClient } from '@tanstack/react-query'
import { useApi } from '../ApiProvider'
import type { Attachment, AttachmentOwner } from '../models/attachment'
import { useSessionMutation } from './session'

// Element mutations wait for the project queries. Attachment retries must not delay those saves.
export const attachmentKey = (projectId: string) => ['attachments', projectId] as const
export function useAttachments(projectId: string, owners: AttachmentOwner[]) {
  const { attachments } = useApi()
  return useQuery({
    queryKey: [...attachmentKey(projectId), owners],
    queryFn: async () => {
      const files: Attachment[] = []
      for (let index = 0; index < owners.length; index += 6) {
        const batch = await Promise.all(owners.slice(index, index + 6).map(async (owner) =>
          (await attachments.list(projectId, owner)).filter((file) => file.owner.type === owner.type && file.owner.id === owner.id)))
        files.push(...batch.flat())
      }
      return files
    },
  })
}
export function useUploadAttachment(projectId: string) {
  const { attachments } = useApi()
  const cache = useQueryClient()
  return useSessionMutation({
    mutationFn: ({ owner, file, uploadedBy, onProgress }: { owner: AttachmentOwner; file: File; uploadedBy: string; onProgress: (percent: number) => void }) => attachments.upload(projectId, owner, file, uploadedBy, onProgress),
    onSuccess: () => cache.invalidateQueries({ queryKey: attachmentKey(projectId) }),
  })
}
export function useDeleteAttachment(projectId: string) {
  const { attachments } = useApi()
  const cache = useQueryClient()
  return useSessionMutation({ mutationFn: (file: Attachment) => attachments.delete(projectId, file.id, file.owner), onSuccess: () => cache.invalidateQueries({ queryKey: attachmentKey(projectId) }) })
}
