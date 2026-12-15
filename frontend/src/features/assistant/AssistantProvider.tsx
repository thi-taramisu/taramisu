import { useCallback, useEffect, useMemo, useState, type ReactNode } from 'react'
import { useAuth } from '@/auth/useAuth'
import { useAskAssistant, type AssistantOpenElement } from '../../api/queries/assistant'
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

  // Signed out: whoever signs in next does not see the conversation of the ended session or get its answer.
  if (sessionEnded && chat !== EMPTY) setChat(EMPTY)
  useEffect(() => {
    if (sessionEnded) reset()
  }, [sessionEnded, reset])

  const setDraft = useCallback((draft: string) => setChat((current) => ({ ...current, draft })), [])

  const startOver = useCallback(() => {
    setChat((current) => ({ messages: [], draft: current.draft }))
    reset()
  }, [reset])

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
      // The open project and element go with every question, so after a switch "this project" and "this asset"
      // mean the ones open now.
      mutate(
        { messages: history.slice(-MAX_HISTORY).map((m) => ({ role: m.role, content: m.content })), projectId, openElement },
        {
          onSuccess: (answer) =>
            whileAsked((current) => ({
              ...current,
              messages: [...current.messages, { role: 'assistant', content: answer.answer, toolsUsed: answer.tools_used ?? [], usage: answer.usage }],
            })),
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
    () => ({ ...chat, setDraft, pending, error, ask, startOver }),
    [chat, setDraft, pending, error, ask, startOver],
  )

  return <AssistantContext.Provider value={conversation}>{children}</AssistantContext.Provider>
}
