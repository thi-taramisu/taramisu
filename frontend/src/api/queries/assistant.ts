import { useMutation, useQuery } from '@tanstack/react-query'
import { useApi } from '../ApiProvider'
import { useAuth } from '../../auth/useAuth'
import type { components } from '../schema'

// REAL: AI assistant prototype (#229, #411) on the generated client.

export type AssistantMessage = components['schemas']['AssistantMessage']
export type AssistantAnswer = components['schemas']['AssistantOutputBody']
export type AssistantOpenElement = components['schemas']['AssistantOpenElement']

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

// Only projects of the backend have a UUID; the example project lives in the frontend, so the assistant cannot read it.
const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i

/** Whether an ID is one of the backend, which the assistant can read; the example project's IDs are not. */
export function isBackendId(id: string): boolean {
  return UUID.test(id)
}

/** A question with the conversation so far and the project and element open in the workspace, if any. */
export interface AssistantQuestion {
  messages: AssistantMessage[]
  projectId?: string
  openElement?: AssistantOpenElement
}

/** The request body: the open project and its open element only if the backend has them, which their UUIDs show. */
function questionBody({ messages, projectId, openElement }: AssistantQuestion) {
  if (!projectId || !UUID.test(projectId)) return { messages }
  if (!openElement || !UUID.test(openElement.id)) return { messages, project_id: projectId }
  return { messages, project_id: projectId, open_element: openElement }
}

/**
 * Asks the assistant about the signed-in user's projects, `POST /api/v1/assistant`. The assistant finds the project
 * itself; in a workspace it is told which project (#485) and which element (#517) are open. Nothing is stored on the
 * server.
 */
export function useAskAssistant() {
  const { client } = useApi()
  return useMutation({
    mutationFn: async (question: AssistantQuestion) => {
      const body = questionBody(question)
      const { data, error, response } = await client.POST('/api/v1/assistant', { body })
      if (error || !data) throw new AssistantError(response.status, error?.detail ?? 'The assistant did not answer.')
      return data
    },
  })
}
