import { useEffect, useRef, type FormEvent, type KeyboardEvent } from 'react'
import type { TFunction } from 'i18next'
import { useTranslation } from 'react-i18next'
import { useLocation } from 'react-router-dom'
import { Loader2, Plus, Send, Sparkles, X } from 'lucide-react'
import { Button } from '@/components/ui/button'
import { Textarea } from '@/components/ui/textarea'
import { cn } from '@/lib/utils'
import { useAuth } from '@/auth/useAuth'
import { useAssistantConversation, type ChatEntry } from './AssistantContext'
import { AssistantMarkdown } from './AssistantMarkdown'
import { AssistantError, type AssistantOpenElement } from '../../api/queries/assistant'
import { openElementAt } from './openElement'
import { AnswerSteps, StepList } from './AssistantSteps'

// Outside a workspace, the suggestions need only the project list. A question that reads every project can run into
// the limit of model calls per question when the user has many projects. With an element open, the assistant knows it
// and its item definition (#517).
function suggestions(t: TFunction, projectId?: string, openElement?: AssistantOpenElement): string[] {
  switch (openElement?.type) {
    case 'item_definition': return [t('assistant.itemAssets'), t('assistant.itemDamageScenarios')]
    case 'asset': return [t('assistant.assetProperties'), t('assistant.assetDamageScenarios')]
    case 'damage_scenario': return [t('assistant.damageScenarioImpact'), t('assistant.damageScenarioProperties')]
  }
  return projectId
    ? [t('assistant.overview'), t('assistant.items')]
    : [t('assistant.projects'), t('assistant.roles')]
}

// Keep backend function names out of the conversation, including tools the panel does not know yet.
function toolLabel(name: string, t: TFunction) {
  switch (name) {
    case 'list_projects': return t('assistant.projectList')
    case 'get_project': return t('assistant.project')
    case 'list_item_definitions': return t('assistant.itemDefinitions')
    case 'list_assets': return t('assistant.assets')
    case 'list_asset_cybersecurity_properties': return t('assistant.cybersecurityProperties')
    case 'list_damage_scenarios': return t('assistant.damageScenarios')
    case 'list_impact_ratings': return t('assistant.impactRatings')
    case 'list_damage_scenario_asset_properties': return t('assistant.damageScenarioLinks')
    default: return t('assistant.projectData')
  }
}

function answerDetails(entry: ChatEntry, t: TFunction): string {
  const parts: string[] = []
  const read = [...new Set((entry.toolsUsed ?? []).map(name => toolLabel(name, t)))]
  if (read.length) parts.push(t('assistant.read', { sources: read.join(', ') }))
  if (entry.usage && (entry.usage.input_tokens || entry.usage.output_tokens)) {
    parts.push(t('assistant.usage', { input: entry.usage.input_tokens, output: entry.usage.output_tokens }))
  }
  return parts.join(' · ')
}

function errorText(error: Error, t: TFunction): string {
  if (error instanceof AssistantError) {
    if (error.status === 401) return t('assistant.signInPrompt')
    if (error.status === 422) return t('assistant.invalidQuestion')
    if (error.status === 429) return t('assistant.busy')
    if (error.status === 503) return t('assistant.unavailable')
  }
  return t('assistant.failed')
}

/**
 * Collapsible chat with the AI assistant (prototype, #229). The assistant answers about all projects the user can
 * read and finds the project itself (#411), so the panel does not choose one. In a workspace it names the open
 * project (#485) and the element open in the URL (#517) with every question; on the project list it names none. The
 * conversation comes from the AssistantProvider, so every page that shows the panel shows the same one.
 */
export function AssistantPanel({ open, onClose, projectId }: { open: boolean; onClose?: () => void; projectId?: string }) {
  const { t } = useTranslation()
  const { status, signIn } = useAuth()
  const { pathname } = useLocation()
  const signedIn = status === 'authenticated'
  const { messages, draft, setDraft, pending, steps, error, ask: askIn, startOver } = useAssistantConversation()
  const openElement = projectId ? openElementAt(pathname) : undefined
  const ask = (text: string) => askIn(text, projectId, openElement)
  const bottomRef = useRef<HTMLDivElement>(null)
  const inputRef = useRef<HTMLTextAreaElement>(null)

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

  const Container = onClose ? 'aside' : 'div'
  if (!open) return null

  return (
    <Container aria-label={onClose ? t('navigation.assistant') : undefined} className={cn('flex flex-col bg-background', onClose ? 'w-96 shrink-0 border-l' : 'min-h-0 flex-1')}>
      {onClose ? (
        <div className="flex items-center gap-2 border-b px-3 py-2">
          <Sparkles className="size-5 text-primary" aria-hidden />
          <span className="font-medium">{t('navigation.assistant')}</span>
          <Button size="icon-sm" variant="ghost" className="ml-auto" aria-label={t('assistant.newConversation')} onClick={startOver}>
            <Plus />
          </Button>
          <Button size="icon-sm" variant="ghost" aria-label={t('assistant.close')} onClick={onClose}>
            <X />
          </Button>
        </div>
      ) : (messages.length > 0 || error) && (
        <div className="flex justify-end px-3 pt-2">
          <Button size="xs" variant="ghost" className="text-muted-foreground" onClick={() => { startOver(); inputRef.current?.focus() }}>
            <Plus /> {t('assistant.newConversation')}
          </Button>
        </div>
      )}

      {!signedIn && (
        <div className={cn('space-y-2 border-b py-3 text-sm', onClose ? 'px-3' : 'px-4')}>
          <p className="text-muted-foreground">{t('assistant.signInPrompt')}</p>
          <Button size="sm" variant="outline" onClick={() => void signIn(pathname)}>{t('navigation.signIn')}</Button>
        </div>
      )}

      <div className={cn('flex-1 space-y-3 overflow-y-auto py-3 text-sm', onClose ? 'px-3' : 'px-4')} aria-live="polite">
        {signedIn && messages.length === 0 && (
          <div className="space-y-2 text-muted-foreground">
            <p>{t('assistant.welcome')}</p>
            <div className="flex flex-wrap gap-1.5">
              {suggestions(t, projectId, openElement).map(question => (
                <Button key={question} size="xs" variant="outline" className="h-auto max-w-full whitespace-normal py-1 text-left"
                  onClick={() => ask(question)}>
                  {question}
                </Button>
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
              <p className="flex items-center gap-2 text-muted-foreground"><Loader2 className="size-4 animate-spin" aria-hidden /> {t('assistant.thinking')}</p>
            )}
          </div>
        )}
        {error && <p role="alert" className="rounded-lg bg-destructive/10 p-2 text-destructive">{errorText(error, t)}</p>}
        <div ref={bottomRef} />
      </div>

      <form className={cn('flex items-end gap-2 border-t py-3', onClose ? 'px-3' : 'px-4')} onSubmit={(e: FormEvent) => { e.preventDefault(); ask(draft) }}>
        <Textarea ref={inputRef} rows={2} className="min-h-0 flex-1 resize-none" value={draft} onChange={(e) => setDraft(e.target.value)}
          onKeyDown={onKeyDown} maxLength={4000} disabled={!signedIn} aria-label={t('assistant.message')}
          placeholder={t(signedIn ? 'assistant.placeholder' : 'assistant.signInFirst')} />
        <Button type="submit" size="icon" aria-label={t('assistant.send')} disabled={!signedIn || !draft.trim() || pending}>
          <Send />
        </Button>
      </form>
    </Container>
  )
}

function Bubble({ entry }: { entry: ChatEntry }) {
  const { t } = useTranslation()
  const user = entry.role === 'user'
  const details = user ? null : answerDetails(entry, t)
  return (
    <div className={cn('flex flex-col', user ? 'items-end' : 'items-start')}>
      <div className={cn('max-w-[85%] rounded-2xl px-3 py-2',
        user ? 'bg-primary text-primary-foreground whitespace-pre-wrap' : 'bg-muted text-foreground')}>
        {user ? entry.content : <AssistantMarkdown>{entry.content}</AssistantMarkdown>}
      </div>
      {details && (
        <p className="mt-0.5 text-xs text-muted-foreground">{details}</p>
      )}
      {!user && <AnswerSteps steps={entry.steps ?? []} />}
    </div>
  )
}
