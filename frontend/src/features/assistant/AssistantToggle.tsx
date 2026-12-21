import { Sparkles } from 'lucide-react'
import { useTranslation } from 'react-i18next'
import { Button } from '@/components/ui/button'

/** Toggle the assistant panel independently of global search. */
export function AssistantToggle({ open, onToggle }: { open: boolean; onToggle: React.MouseEventHandler<HTMLButtonElement> }) {
  const { t } = useTranslation()
  return (
    <Button
      type="button"
      variant={open ? 'default' : 'ghost'}
      size="sm"
      className="h-full gap-1.5 rounded-md px-2.5"
      aria-label={t('navigation.askAssistant')}
      aria-pressed={open}
      title={t('navigation.askAssistant')}
      onClick={onToggle}
    >
      <Sparkles aria-hidden="true" className="size-4" />
      {t('navigation.ask')}
    </Button>
  )
}
