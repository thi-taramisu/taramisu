import { useEffect, useRef, useState, type FormEvent, type KeyboardEvent } from 'react'
import { useLocation } from 'react-router-dom'
import { Bot, Loader2, Plus, Send, X } from 'lucide-react'
import { Button } from '@/components/ui/button'
import { Textarea } from '@/components/ui/textarea'
import { cn } from '@/lib/utils'
import { useAuth } from '@/auth/useAuth'
import { AssistantMarkdown } from './AssistantMarkdown'
import { AssistantError, useAskAssistant, useRealProjects, type AssistantMessage } from '../../api/queries/assistant'

// The backend accepts at most 20 messages; older ones are dropped from the request, not from the view.
const MAX_HISTORY = 20
const SUGGESTIONS = ['What is this project about?', 'Which item definitions are there?']

type Usage = { input_tokens: number; output_tokens: number }
type ChatEntry = AssistantMessage & { toolsUsed?: string[]; usage?: Usage }

// Plain names for the backend's tools, so the panel does not show function names. A tool without a name here
// is shown as UNKNOWN_TOOL_LABEL.
const TOOL_LABELS: Record<string, string> = {
  get_project: 'project',
  list_item_definitions: 'item definitions',
}

const UNKNOWN_TOOL_LABEL = 'project data'

const numberFormat = new Intl.NumberFormat('en')

/** "Read: project, item definitions · 1,240 tokens in / 180 out"; parts without data are left out. */
function answerDetails(entry: ChatEntry): string {
  const parts: string[] = []
  const read = [...new Set((entry.toolsUsed ?? []).map((name) => TOOL_LABELS[name] ?? UNKNOWN_TOOL_LABEL))]
  if (read.length) parts.push(`Read: ${read.join(', ')}`)
  if (entry.usage && (entry.usage.input_tokens || entry.usage.output_tokens)) {
    parts.push(`${numberFormat.format(entry.usage.input_tokens)} tokens in / ${numberFormat.format(entry.usage.output_tokens)} out`)
  }
  return parts.join(' · ')
}

function errorText(error: Error): string {
  if (error instanceof AssistantError) {
    if (error.status === 429) return 'The assistant is busy. Try again in a few seconds.'
    if (error.status === 503) return 'The assistant is not available right now.'
  }
  return error.message
}

/**
 * Collapsible chat with the AI assistant (prototype, #229). The workspace still shows mock data, so the panel asks
 * about the user's first real project and names it in its header. Once the workspace shows real projects, it passes
 * its project instead. The conversation lives only in this component; the server stores nothing.
 */
export function AssistantPanel({ open, onClose }: { open: boolean; onClose: () => void }) {
  const { status, user, signIn } = useAuth()
  const { pathname } = useLocation()
  const signedIn = status === 'authenticated'
  const projects = useRealProjects(user?.sub, open && signedIn)
  const ask = useAskAssistant()
  const [messages, setMessages] = useState<ChatEntry[]>([])
  const [draft, setDraft] = useState('')
  const bottomRef = useRef<HTMLDivElement>(null)

  const projectList = projects.data ?? []
  const activeProject = projectList.at(0)
  const activeProjectId = activeProject?.id ?? ''

  // Keep the newest message in view; scrolling is cheap, so it simply runs after every render.
  useEffect(() => {
    bottomRef.current?.scrollIntoView?.({ block: 'end' })
  })

  function submit(text: string) {
    const content = text.trim()
    if (!content || !activeProjectId || ask.isPending) return
    const question: ChatEntry = { role: 'user', content }
    const history = [...messages, question]
    setMessages(history)
    setDraft('')
    ask.mutate(
      { projectId: activeProjectId, messages: history.slice(-MAX_HISTORY).map((m) => ({ role: m.role, content: m.content })) },
      {
        onSuccess: (answer) =>
          setMessages((current) => [...current, { role: 'assistant', content: answer.answer, toolsUsed: answer.tools_used ?? [], usage: answer.usage }]),
        // An unanswered question would be sent again with the next one. It goes back to the input instead,
        // unless the user has already typed something new.
        onError: () => {
          setMessages((current) => current.filter((m) => m !== question))
          setDraft((current) => current || content)
        },
      },
    )
  }

  function onKeyDown(e: KeyboardEvent<HTMLTextAreaElement>) {
    // Enter confirms an open IME composition (Japanese, Chinese, Korean); it must not send the message.
    if (e.nativeEvent.isComposing) return
    if (e.key === 'Enter' && !e.shiftKey) {
      e.preventDefault()
      submit(draft)
    }
  }

  if (!open) return null
  const ready = Boolean(activeProjectId)

  return (
    <aside aria-label="Assistant" className="flex w-96 shrink-0 flex-col border-l bg-background">
      <div className="flex items-center gap-2 border-b px-3 py-2">
        <Bot className="size-5 text-primary" aria-hidden />
        <span className="font-medium">Assistant</span>
        {/* The workspace may show another project, so the panel says which one it reads. */}
        {activeProject && <span className="min-w-0 truncate text-xs text-muted-foreground" title={activeProject.name}>{activeProject.name}</span>}
        <Button size="icon-sm" variant="ghost" className="ml-auto" aria-label="New conversation" onClick={() => { setMessages([]); ask.reset() }}>
          <Plus />
        </Button>
        <Button size="icon-sm" variant="ghost" aria-label="Close assistant" onClick={onClose}>
          <X />
        </Button>
      </div>

      {!signedIn && (
        <div className="space-y-2 border-b px-3 py-3 text-sm">
          <p className="text-muted-foreground">Sign in to ask the assistant about your projects.</p>
          <Button size="sm" variant="outline" onClick={() => void signIn(pathname)}>Sign in</Button>
        </div>
      )}
      {(projects.isError || (projects.isSuccess && !projectList.length)) && (
        <p className={cn('border-b px-3 py-2 text-xs', projects.isError ? 'text-destructive' : 'text-muted-foreground')}>
          {projects.isError ? 'The projects could not be loaded.' : 'You have no projects in the database yet.'}
        </p>
      )}

      <div className="flex-1 space-y-3 overflow-y-auto p-3 text-sm" aria-live="polite">
        {ready && messages.length === 0 && (
          <div className="space-y-2 text-muted-foreground">
            <p>Ask me about this project. I can only read; I do not change anything.</p>
            <div className="flex flex-wrap gap-1.5">
              {SUGGESTIONS.map((s) => (
                <Button key={s} size="xs" variant="outline" onClick={() => submit(s)}>{s}</Button>
              ))}
            </div>
          </div>
        )}
        {messages.map((m, i) => <Bubble key={i} entry={m} />)}
        {ask.isPending && (
          <p className="flex items-center gap-2 text-muted-foreground"><Loader2 className="size-4 animate-spin" aria-hidden /> Thinking…</p>
        )}
        {ask.isError && <p role="alert" className="rounded-lg bg-destructive/10 p-2 text-destructive">{errorText(ask.error)}</p>}
        <div ref={bottomRef} />
      </div>

      <form className="flex items-end gap-2 border-t p-3" onSubmit={(e: FormEvent) => { e.preventDefault(); submit(draft) }}>
        <Textarea rows={2} className="min-h-0 flex-1 resize-none" value={draft} onChange={(e) => setDraft(e.target.value)}
          onKeyDown={onKeyDown} maxLength={4000} disabled={!ready} aria-label="Message to the assistant"
          placeholder={ready ? 'Message… (Enter sends, Shift+Enter new line)' : 'Choose a project first'} />
        <Button type="submit" size="icon" aria-label="Send" disabled={!ready || !draft.trim() || ask.isPending}>
          <Send />
        </Button>
      </form>
    </aside>
  )
}

function Bubble({ entry }: { entry: ChatEntry }) {
  const user = entry.role === 'user'
  return (
    <div className={cn('flex flex-col', user ? 'items-end' : 'items-start')}>
      <div className={cn('max-w-[85%] rounded-2xl px-3 py-2',
        user ? 'bg-primary text-primary-foreground whitespace-pre-wrap' : 'bg-muted text-foreground')}>
        {user ? entry.content : <AssistantMarkdown>{entry.content}</AssistantMarkdown>}
      </div>
      {!user && answerDetails(entry) && (
        <p className="mt-0.5 text-xs text-muted-foreground">{answerDetails(entry)}</p>
      )}
    </div>
  )
}
