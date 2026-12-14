import { Sparkles } from 'lucide-react'
import { useTranslation } from 'react-i18next'
import { Button } from '@/components/ui/button'

/** Button inside the header search field that opens and closes the assistant panel. */
export function AssistantToggle({ open, onToggle }: { open: boolean; onToggle: () => void }) {
  const { t } = useTranslation()
  return (
    <Button size="sm" variant={open ? 'default' : 'secondary'} className="h-8" aria-label={t('navigation.askAssistant')} aria-pressed={open} onClick={onToggle}>
      <Sparkles aria-hidden="true" /> <span className="hidden sm:inline">{t('navigation.ask')}</span>
    </Button>
  )
}
