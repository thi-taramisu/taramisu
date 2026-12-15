import { useQuery, useQueryClient } from '@tanstack/react-query'
import { useApi } from '../ApiProvider'
import type { AttachmentOwner } from '../models/attachment'
import { useSessionMutation } from './session'

export const attachmentKey = (projectId: string) => ['projects', projectId, 'attachments'] as const
export function useAttachments(projectId: string) {
  const { attachments } = useApi()
  return useQuery({ queryKey: attachmentKey(projectId), queryFn: () => attachments.list(projectId) })
}
export function useUploadAttachment(projectId: string) {
  const { attachments } = useApi()
  const cache = useQueryClient()
  return useSessionMutation({
    mutationFn: ({ owner, file, uploadedBy }: { owner: AttachmentOwner; file: File; uploadedBy: string }) => attachments.upload(projectId, owner, file, uploadedBy),
    onSuccess: () => cache.invalidateQueries({ queryKey: attachmentKey(projectId) }),
  })
}
export function useDeleteAttachment(projectId: string) {
  const { attachments } = useApi()
  const cache = useQueryClient()
  return useSessionMutation({ mutationFn: (id: string) => attachments.delete(projectId, id), onSuccess: () => cache.invalidateQueries({ queryKey: attachmentKey(projectId) }) })
}
