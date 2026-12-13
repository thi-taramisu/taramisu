import { useState } from 'react'
import { Tabs } from 'radix-ui'
import { X } from 'lucide-react'
import { useTranslation } from 'react-i18next'
import { Button } from '@/components/ui/button'
import { useAssistantEnabled } from '../../api/queries/assistant'
import { AssistantPanel } from '../assistant/AssistantPanel'

export function MetaSidebar({ open, onClose }: { open: boolean; onClose: () => void }) {
  const { t } = useTranslation()
  const enabled = useAssistantEnabled()
  const [selected, setSelected] = useState('attachments')
  const active = selected === 'ai' && !enabled ? 'attachments' : selected
  if (!open) return null

  return (
    <aside id="meta-sidebar" aria-label={t('metaSidebar.title')}
      className="absolute inset-y-0 right-0 z-10 flex w-96 max-w-full flex-col border-l bg-background shadow-lg xl:static xl:shrink-0 xl:shadow-none">
      <div className="flex items-center justify-between border-b px-4 py-2">
        <h2 className="text-sm font-semibold">{t('metaSidebar.title')}</h2>
        <Button size="icon-sm" variant="ghost" onClick={onClose} aria-label={t('metaSidebar.close')}><X /></Button>
      </div>
      <Tabs.Root value={active} onValueChange={setSelected} className="flex min-h-0 flex-1 flex-col">
        <Tabs.List aria-label={t('metaSidebar.title')} className="flex border-b px-2">
          {(['attachments', 'guidance', 'ai'] as const).filter(tab => tab !== 'ai' || enabled).map(tab => (
            <Tabs.Trigger key={tab} value={tab}
              className="border-b-2 border-transparent px-3 py-2 text-sm text-muted-foreground data-[state=active]:border-primary data-[state=active]:text-foreground">
              {t(`metaSidebar.${tab}`)}
            </Tabs.Trigger>
          ))}
        </Tabs.List>
        <Tabs.Content value="attachments" className="p-4 text-sm text-muted-foreground">{t('metaSidebar.emptyAttachments')}</Tabs.Content>
        <Tabs.Content value="guidance" className="p-4 text-sm text-muted-foreground">{t('metaSidebar.emptyGuidance')}</Tabs.Content>
        {enabled && <Tabs.Content value="ai" className="min-h-0 flex-1 data-[state=active]:flex"><AssistantPanel open /></Tabs.Content>}
      </Tabs.Root>
    </aside>
  )
}
