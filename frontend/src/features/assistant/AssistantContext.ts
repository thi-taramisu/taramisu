import { createContext, useContext } from 'react'
import type { AssistantMessage, AssistantOpenElement } from '../../api/queries/assistant'

export type ChatEntry = AssistantMessage & { toolsUsed?: string[]; usage?: { input_tokens: number; output_tokens: number } }

/** The conversation with the assistant, the text in the input and the question that is being answered. */
export interface AssistantConversation {
  messages: ChatEntry[]
  draft: string
  setDraft: (draft: string) => void
  pending: boolean
  error: Error | null
  /**
   * Sends a question, with the project and the element open in the workspace if there are any; without text, signed
   * out or while another question is being answered it does nothing.
   */
  ask: (text: string, projectId?: string, openElement?: AssistantOpenElement) => void
  /** Empties the conversation and drops an answer that is still on its way. */
  startOver: () => void
}

export const AssistantContext = createContext<AssistantConversation | null>(null)

export function useAssistantConversation(): AssistantConversation {
  const conversation = useContext(AssistantContext)
  if (!conversation) throw new Error('useAssistantConversation needs an AssistantProvider above it')
  return conversation
}
