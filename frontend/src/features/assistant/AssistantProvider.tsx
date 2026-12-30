import { useCallback, useEffect, useMemo, useRef, useState, type ReactNode } from 'react'
import { useAuth } from '@/auth/useAuth'
import { useAskAssistant, type AssistantOpenElement, type AssistantStep } from '../../api/queries/assistant'
import { AssistantContext, type ChatEntry } from './AssistantContext'

// The backend accepts at most 20 messages; older ones are dropped from the request, not from the view.
const MAX_HISTORY = 20

/** The messages and the text in the input, changed together. */
interface Chat {
  messages: ChatEntry[]
  draft: string
}

const EMPTY: Chat = { messages: [], draft: '' }

/**
 * One conversation with the assistant across all routes. The project list and the workspace each show it in their
 * own panel, so it has to live above both: the conversation and an answer that is still on its way stay when the
 * user opens a project. It lives only in memory; the server stores nothing.
 */
export function AssistantProvider({ children }: { children: ReactNode }) {
  const { status } = useAuth()
  const signedIn = status === 'authenticated'
  const sessionEnded = !signedIn && status !== 'refreshing'
  const { mutate, reset, isPending: pending, error } = useAskAssistant()
  const [chat, setChat] = useState(EMPTY)
  const [steps, setSteps] = useState<AssistantStep[]>([])
  // Cancels the question that is being answered, so the backend stops working on it (#518).
  const running = useRef<AbortController | null>(null)

  const cancel = useCallback(() => {
    running.current?.abort()
    running.current = null
    reset()
  }, [reset])

  // Signed out: whoever signs in next does not see the conversation of the ended session or get its answer.
  if (sessionEnded && chat !== EMPTY) setChat(EMPTY)
  if (sessionEnded && steps.length) setSteps([])
  useEffect(() => {
    if (sessionEnded) cancel()
  }, [sessionEnded, cancel])

  const setDraft = useCallback((draft: string) => setChat((current) => ({ ...current, draft })), [])

  const startOver = useCallback(() => {
    setChat((current) => ({ messages: [], draft: current.draft }))
    setSteps([])
    cancel()
  }, [cancel])

  const ask = useCallback(
    (text: string, projectId?: string, openElement?: AssistantOpenElement) => {
      const content = text.trim()
      if (!content || !signedIn || pending) return
      const question: ChatEntry = { role: 'user', content }
      const history = [...chat.messages, question]
      setChat({ messages: history, draft: '' })
      // The answer and the error only count while the question is still in the conversation: after a new
      // conversation or a sign-out they belong nowhere.
      const whileAsked = (next: (current: Chat) => Chat) => setChat((current) => (current.messages.includes(question) ? next(current) : current))
      const controller = new AbortController()
      running.current = controller
      setSteps([])
      // Steps of a cancelled question come too late; they are dropped.
      const onSteps = (next: AssistantStep[]) => {
        if (running.current === controller) setSteps(next)
      }
      // The open project and element go with every question, so after a switch "this project" and "this asset"
      // mean the ones open now.
      mutate(
        { messages: history.slice(-MAX_HISTORY).map((m) => ({ role: m.role, content: m.content })), projectId, openElement, onSteps, signal: controller.signal },
        {
          onSuccess: (answer) =>
            whileAsked((current) => ({
              ...current,
              messages: [
                ...current.messages,
                { role: 'assistant', content: answer.answer, toolsUsed: answer.tools_used ?? [], usage: answer.usage, steps: answer.steps },
              ],
            })),
          onSettled: () => {
            if (running.current !== controller) return
            running.current = null
            setSteps([])
          },
          // An unanswered question would be sent again with the next one. It goes back to the input instead,
          // unless the user has already typed something new.
          onError: () =>
            whileAsked((current) => ({ messages: current.messages.filter((m) => m !== question), draft: current.draft || content })),
        },
      )
    },
    [chat.messages, mutate, pending, signedIn],
  )

  const conversation = useMemo(
    () => ({ ...chat, setDraft, pending, steps, error, ask, startOver }),
    [chat, setDraft, pending, steps, error, ask, startOver],
  )

  return <AssistantContext.Provider value={conversation}>{children}</AssistantContext.Provider>
}
