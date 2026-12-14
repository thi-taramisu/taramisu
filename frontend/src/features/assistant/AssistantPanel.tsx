import { useEffect, useRef, type FormEvent, type KeyboardEvent } from 'react'
import { useLocation } from 'react-router-dom'
import { Bot, Loader2, Plus, Send, X } from 'lucide-react'
import { Button } from '@/components/ui/button'
import { Textarea } from '@/components/ui/textarea'
import { cn } from '@/lib/utils'
import { useAuth } from '@/auth/useAuth'
import { useAssistantConversation, type ChatEntry } from './AssistantContext'
import { AssistantMarkdown } from './AssistantMarkdown'
import { AssistantError, type AssistantOpenElement } from '../../api/queries/assistant'
import { openElementAt } from './openElement'
import { AnswerSteps, StepList } from './AssistantSteps'

// Both suggestions need only the project list. A question that reads every project can run into the limit of model
// calls per question when the user has many projects.
const SUGGESTIONS = ['Which projects do I have?', 'What is my role in each of my projects?']

// In a workspace the assistant knows the open project, so it needs no project list for these.
const PROJECT_SUGGESTIONS = ['What is this project about?', 'Which item definitions does this project have?']

// With an element open, the assistant knows it and its item definition (#517).
const ELEMENT_SUGGESTIONS: Record<AssistantOpenElement['type'], string[]> = {
  item_definition: ['Which assets does this item definition have?', 'Which damage scenarios does this item definition have?'],
  asset: ['Which cybersecurity properties does this asset have?', 'Which damage scenarios compromise this asset?'],
  damage_scenario: ['How is the impact of this damage scenario rated?', 'Which properties does this damage scenario compromise?'],
}

function suggestions(projectId?: string, openElement?: AssistantOpenElement): string[] {
  if (openElement) return ELEMENT_SUGGESTIONS[openElement.type]
  return projectId ? PROJECT_SUGGESTIONS : SUGGESTIONS
}

// Plain names for the backend's tools, so the panel does not show function names. A tool without a name here
// is shown as UNKNOWN_TOOL_LABEL.
const TOOL_LABELS: Record<string, string> = {
  list_projects: 'project list',
  get_project: 'project',
  list_item_definitions: 'item definitions',
  list_assets: 'assets',
  list_cybersecurity_properties: 'cybersecurity properties',
  list_damage_scenarios: 'damage scenarios',
  list_impact_ratings: 'impact ratings',
  list_damage_scenario_property_links: 'damage scenario links',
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
 * Collapsible chat with the AI assistant (prototype, #229). The assistant answers about all projects the user can
 * read and finds the project itself (#411), so the panel does not choose one. In a workspace it names the open
 * project (#485) and the element open in the URL (#517) with every question; on the project list it names none. The
 * conversation comes from the AssistantProvider, so every page that shows the panel shows the same one.
 */
export function AssistantPanel({ open, onClose, projectId }: { open: boolean; onClose: () => void; projectId?: string }) {
  const { status, signIn } = useAuth()
  const { pathname } = useLocation()
  const signedIn = status === 'authenticated'
  const { messages, draft, setDraft, pending, steps, error, ask: askIn, startOver } = useAssistantConversation()
  const openElement = projectId ? openElementAt(pathname) : undefined
  const ask = (text: string) => askIn(text, projectId, openElement)
  const bottomRef = useRef<HTMLDivElement>(null)

  // Keep the newest message in view; scrolling is cheap, so it simply runs after every render.
  useEffect(() => {
    bottomRef.current?.scrollIntoView?.({ block: 'end' })
  })

  function onKeyDown(e: KeyboardEvent<HTMLTextAreaElement>) {
    // Enter confirms an open IME composition (Japanese, Chinese, Korean); it must not send the message.
    if (e.nativeEvent.isComposing) return
    if (e.key === 'Enter' && !e.shiftKey) {
      e.preventDefault()
      ask(draft)
    }
  }

  if (!open) return null

  return (
    <aside aria-label="Assistant" className="flex w-96 shrink-0 flex-col border-l bg-background">
      <div className="flex items-center gap-2 border-b px-3 py-2">
        <Bot className="size-5 text-primary" aria-hidden />
        <span className="font-medium">Assistant</span>
        <Button size="icon-sm" variant="ghost" className="ml-auto" aria-label="New conversation" onClick={startOver}>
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

      <div className="flex-1 space-y-3 overflow-y-auto p-3 text-sm" aria-live="polite">
        {signedIn && messages.length === 0 && (
          <div className="space-y-2 text-muted-foreground">
            <p>Ask me about your projects. I can only read; I do not change anything.</p>
            <div className="flex flex-wrap gap-1.5">
              {suggestions(projectId, openElement).map((s) => (
                <Button key={s} size="xs" variant="outline" onClick={() => ask(s)}>{s}</Button>
              ))}
            </div>
          </div>
        )}
        {messages.map((m, i) => <Bubble key={i} entry={m} />)}
        {pending && (
          // The steps show live while the assistant works (#518); between them it thinks.
          <div className="space-y-1">
            {steps.length > 0 && <StepList steps={steps} />}
            {!steps.some((step) => step.state === 'reading') && (
              <p className="flex items-center gap-2 text-muted-foreground"><Loader2 className="size-4 animate-spin" aria-hidden /> Thinking…</p>
            )}
          </div>
        )}
        {error && <p role="alert" className="rounded-lg bg-destructive/10 p-2 text-destructive">{errorText(error)}</p>}
        <div ref={bottomRef} />
      </div>

      <form className="flex items-end gap-2 border-t p-3" onSubmit={(e: FormEvent) => { e.preventDefault(); ask(draft) }}>
        <Textarea rows={2} className="min-h-0 flex-1 resize-none" value={draft} onChange={(e) => setDraft(e.target.value)}
          onKeyDown={onKeyDown} maxLength={4000} disabled={!signedIn} aria-label="Message to the assistant"
          placeholder={signedIn ? 'Message… (Enter sends, Shift+Enter new line)' : 'Sign in first'} />
        <Button type="submit" size="icon" aria-label="Send" disabled={!signedIn || !draft.trim() || pending}>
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
      {!user && <AnswerSteps steps={entry.steps ?? []} />}
    </div>
  )
}
