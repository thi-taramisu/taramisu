import { useMutation, useQuery } from '@tanstack/react-query'
import { useApi } from '../ApiProvider'
import { useAuth } from '../../auth/useAuth'
import type { components } from '../schema'
import { readServerSentEvents } from '../serverSentEvents'

// REAL: AI assistant prototype (#229, #411) on the generated client.

export type AssistantMessage = components['schemas']['AssistantMessage']
export type AssistantOpenElement = components['schemas']['AssistantOpenElement']
type StepStarted = components['schemas']['AssistantStepStarted']
type StepFinished = components['schemas']['AssistantStepFinished']

/** A step of a question: what the assistant reads, in plain words, and whether it is still reading (#518). */
export interface AssistantStep {
  label: string
  /** Name of the record whose data the step reads, if the assistant knew it. */
  record?: string
  state: 'reading' | 'read' | 'failed'
}

/** The answer with the steps that led to it. */
export type AssistantAnswer = components['schemas']['AssistantOutputBody'] & { steps: AssistantStep[] }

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
  /** Gets the steps so far whenever one starts or ends. */
  onSteps?: (steps: AssistantStep[]) => void
  /** Cancels the question: the backend stops reading and asking the model. */
  signal?: AbortSignal
}

/** The request body: the open project and its open element only if the backend has them, which their UUIDs show. */
function questionBody({ messages, projectId, openElement }: Pick<AssistantQuestion, 'messages' | 'projectId' | 'openElement'>) {
  if (!projectId || !UUID.test(projectId)) return { messages }
  if (!openElement || !UUID.test(openElement.id)) return { messages, project_id: projectId }
  return { messages, project_id: projectId, open_element: openElement }
}

/**
 * Asks the assistant about the signed-in user's projects, `POST /api/v1/assistant`. The assistant finds the project
 * itself; in a workspace it is told which project (#485) and which element (#517) are open. The steps stream in as
 * server-sent events while the assistant works (#518). Nothing is stored on the server.
 */
export function useAskAssistant() {
  const { client } = useApi()
  return useMutation({
    mutationFn: async ({ onSteps, signal, ...question }: AssistantQuestion): Promise<AssistantAnswer> => {
      const { data, error, response } = await client.POST('/api/v1/assistant', {
        body: questionBody(question),
        headers: { Accept: 'text/event-stream' },
        parseAs: 'stream',
        signal,
      })
      if (error || !data) throw new AssistantError(response.status, error?.detail ?? 'The assistant did not answer.')
      return readAnswer(data, onSteps)
    },
  })
}

/** Reads the stream of a question until its answer; an error event fails the question as an error response would. */
async function readAnswer(stream: ReadableStream<Uint8Array>, onSteps?: (steps: AssistantStep[]) => void): Promise<AssistantAnswer> {
  const steps = new Map<number, AssistantStep>()
  const report = () => onSteps?.([...steps.values()])
  for await (const event of readServerSentEvents(stream)) {
    const data: unknown = JSON.parse(event.data)
    if (event.name === 'step_started') {
      const { step, label, record } = data as StepStarted
      steps.set(step, { label, record, state: 'reading' })
      report()
    } else if (event.name === 'step_finished') {
      const { step, failed } = data as StepFinished
      const started = steps.get(step)
      if (started) steps.set(step, { ...started, state: failed ? 'failed' : 'read' })
      report()
    } else if (event.name === 'answer') {
      return { ...(data as components['schemas']['AssistantOutputBody']), steps: [...steps.values()] }
    } else if (event.name === 'error') {
      const { status, detail } = data as components['schemas']['ErrorModel']
      throw new AssistantError(status ?? 500, detail ?? 'The assistant did not answer.')
    }
    // Other events are for later features; the panel ignores them.
  }
  // The stream ended without an answer, for example because the connection broke.
  throw new AssistantError(502, 'The assistant did not answer.')
}
