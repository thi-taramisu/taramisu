import { useMutation, useQuery } from '@tanstack/react-query'
import { useApi } from '../ApiProvider'
import { useAuth } from '../../auth/useAuth'
import type { components } from '../schema'

// REAL: AI assistant prototype (#229, #411) on the generated client.

export type AssistantMessage = components['schemas']['AssistantMessage']
export type AssistantAnswer = components['schemas']['AssistantOutputBody']

/**
 * Whether the assistant is enabled, `GET /api/v1/assistant`. It is behind the backend flag ASSISTANT_ENABLED (#393),
 * so the workspace and the project list show it only when this is true; signed out, loading and errors count as disabled.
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

/**
 * Asks the assistant about the signed-in user's projects, `POST /api/v1/assistant`. The assistant finds the project
 * itself; nothing is stored on the server.
 */
export function useAskAssistant() {
  const { client } = useApi()
  return useMutation({
    mutationFn: async (messages: AssistantMessage[]) => {
      const { data, error, response } = await client.POST('/api/v1/assistant', { body: { messages } })
      if (error || !data) throw new AssistantError(response.status, error?.detail ?? 'The assistant did not answer.')
      return data
    },
  })
}
