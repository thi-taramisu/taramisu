import { useMutation, useQuery } from '@tanstack/react-query'
import { useApi } from '../ApiProvider'
import { useAuth } from '../../auth/useAuth'
import type { components } from '../schema'

// REAL: AI assistant prototype (#229) on the generated client.

export type AssistantMessage = components['schemas']['AssistantMessage']
export type AssistantAnswer = components['schemas']['AssistantOutputBody']

/**
 * Projects of the signed-in user from the real backend, `GET /api/v1/projects`. The user is part of the key, so a
 * list cached for one account is never used for another.
 */
export function useRealProjects(userId: string | undefined, enabled: boolean) {
  const { client } = useApi()
  return useQuery({
    queryKey: ['assistant', 'projects', userId ?? null],
    enabled,
    queryFn: async () => {
      const { data, error } = await client.GET('/api/v1/projects')
      if (error) throw error
      return data ?? []
    },
  })
}

/**
 * Whether the assistant is enabled, `GET /api/v1/assistant`. It is behind the backend flag ASSISTANT_ENABLED (#393),
 * so the workspace shows it only when this is true; signed out, loading and errors count as disabled.
 */
export function useAssistantEnabled(): boolean {
  const { client } = useApi()
  const signedIn = useAuth().status === 'authenticated'
  const status = useQuery({
    queryKey: ['assistant', 'status'],
    enabled: signedIn,
    queryFn: async () => {
      const { data, error } = await client.GET('/api/v1/assistant')
      if (error) throw error
      return data
    },
  })
  return signedIn && status.data?.enabled === true
}

/** Error of an assistant request with the HTTP status, so the panel can explain 429 and 503. */
export class AssistantError extends Error {
  readonly status: number

  constructor(status: number, message: string) {
    super(message)
    this.status = status
  }
}

/** Asks the assistant, `POST /api/v1/projects/{project_id}/assistant`; nothing is stored on the server. */
export function useAskAssistant() {
  const { client } = useApi()
  return useMutation({
    mutationFn: async ({ projectId, messages }: { projectId: string; messages: AssistantMessage[] }) => {
      const { data, error, response } = await client.POST('/api/v1/projects/{project_id}/assistant', {
        params: { path: { project_id: projectId } },
        body: { messages },
      })
      if (error || !data) throw new AssistantError(response.status, error?.detail ?? 'The assistant did not answer.')
      return data
    },
  })
}
