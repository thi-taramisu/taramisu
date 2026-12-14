import { useEffect, useRef, useState } from 'react'
import Markdown from 'react-markdown'
import excerpts from 'virtual:damage-guidance'
import { Tabs } from 'radix-ui'
import { BookOpen, Paperclip, X, type LucideIcon } from 'lucide-react'
import { useTranslation } from 'react-i18next'
import { Button } from '@/components/ui/button'
import { useAssistantEnabled } from '../../api/queries/assistant'
import { AssistantPanel } from '../assistant/AssistantPanel'

function EmptyState({ icon: Icon, title, hint }: { icon: LucideIcon; title: string; hint: string }) {
  return (
    <div className="flex flex-col items-center gap-1 rounded-lg border border-dashed px-4 py-6 text-center text-sm">
      <Icon aria-hidden="true" className="mb-1 size-4 text-muted-foreground" />
      <p>{title}</p>
      <p className="text-xs text-muted-foreground">{hint}</p>
    </div>
  )
}

export function MetaSidebar({ guidanceKey, projectId, open, overlay, onClose }: { guidanceKey?: string; projectId: string; open: boolean; overlay: boolean; onClose: () => void }) {
  const { t, i18n } = useTranslation()
  const excerpt = guidanceKey && excerpts[guidanceKey]
  const enabled = useAssistantEnabled()
  const [selected, setSelected] = useState('attachments')
  const active = selected === 'ai' && !enabled ? 'attachments' : selected
  const dialog = useRef<HTMLDialogElement>(null)
  useEffect(() => {
    const element = dialog.current
    if (open && overlay && element) {
      element.showModal()
      return () => element.close()
    }
  }, [open, overlay])
  if (!open) return null

  const content = (
    <>
      <div className="flex items-center justify-between pt-2 pr-3 pb-1 pl-4">
        <h2 className="text-sm font-semibold">{t('metaSidebar.title')}</h2>
        <Button size="icon-sm" variant="ghost" onClick={onClose} aria-label={t('metaSidebar.close')}><X /></Button>
      </div>
      <Tabs.Root value={active} onValueChange={setSelected} className="flex min-h-0 flex-1 flex-col">
        <Tabs.List aria-label={t('metaSidebar.title')} className="flex gap-4 border-b px-4">
          {(['attachments', 'guidance', 'ai'] as const).filter(tab => tab !== 'ai' || enabled).map(tab => (
            <Tabs.Trigger key={tab} value={tab}
              // Radix focuses the tab from script on mouse down, which would show the keyboard focus ring.
              onMouseDown={event => event.currentTarget.focus({ focusVisible: false } as FocusOptions)}
              className="-mb-px border-b-2 border-transparent pt-1 pb-2 text-sm text-muted-foreground outline-none transition-colors hover:text-foreground focus-visible:[&>span]:ring-3 data-[state=active]:border-primary data-[state=active]:font-medium data-[state=active]:text-foreground">
              <span className="-mx-1 rounded-sm px-1 py-0.5 ring-ring/50">{t(`metaSidebar.${tab}`)}</span>
            </Tabs.Trigger>
          ))}
        </Tabs.List>
        <Tabs.Content value="attachments" className="overflow-y-auto p-4 outline-none focus-visible:ring-3 focus-visible:ring-ring/50 focus-visible:ring-inset">
          <EmptyState icon={Paperclip} title={t('metaSidebar.emptyAttachments')} hint={t('metaSidebar.emptyAttachmentsHint')} />
        </Tabs.Content>
        <Tabs.Content value="guidance" className="overflow-y-auto p-4 outline-none focus-visible:ring-3 focus-visible:ring-ring/50 focus-visible:ring-inset">
          {excerpt ? (
            <article lang="en" className="space-y-3 text-sm leading-relaxed [&_h2]:text-base [&_h2]:font-semibold">
              {i18n.resolvedLanguage !== 'en' && <p className="text-xs text-muted-foreground">{t('metaSidebar.englishContent')}</p>}
              <Markdown>{excerpt}</Markdown>
            </article>
          ) : <EmptyState icon={BookOpen} title={t('metaSidebar.emptyGuidance')} hint={t('metaSidebar.emptyGuidanceHint')} />}
        </Tabs.Content>
        {enabled && <Tabs.Content value="ai" className="min-h-0 flex-1 outline-none focus-visible:ring-3 focus-visible:ring-ring/50 focus-visible:ring-inset data-[state=active]:flex"><AssistantPanel open projectId={projectId} /></Tabs.Content>}
      </Tabs.Root>
    </>
  )

  return overlay ? (
    <dialog ref={dialog} id="meta-sidebar" aria-label={t('metaSidebar.title')}
      onCancel={event => { event.preventDefault(); onClose() }}
      className="fixed inset-y-0 right-0 left-auto m-0 ml-auto h-dvh max-h-none w-full max-w-full flex-col bg-background text-foreground shadow-lg duration-200 backdrop:bg-black/20 open:flex open:animate-in open:slide-in-from-right motion-reduce:animate-none sm:w-96 sm:border-l">
      {content}
    </dialog>
  ) : (
    <aside id="meta-sidebar" aria-label={t('metaSidebar.title')} className="flex w-96 shrink-0 flex-col border-l bg-background">
      {content}
    </aside>
  )
}
