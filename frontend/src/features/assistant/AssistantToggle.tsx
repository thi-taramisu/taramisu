import { Bot } from 'lucide-react'
import { useTranslation } from 'react-i18next'
import { Button } from '@/components/ui/button'

/** Header button that opens and closes the assistant panel. */
export function AssistantToggle({ open, onToggle }: { open: boolean; onToggle: () => void }) {
  const { t } = useTranslation()
  return (
    <Button size="sm" variant={open ? 'secondary' : 'ghost'} aria-pressed={open} onClick={onToggle}>
      <Bot /> {t('navigation.assistant')}
    </Button>
  )
}
