import { Search } from 'lucide-react'
import { useTranslation } from 'react-i18next'
import { Button } from '@/components/ui/button'
import { cn } from '@/lib/utils'
import { useSearch } from './SearchContext'

export function SearchTrigger({ compact = false, className, label }: { compact?: boolean; className?: string; label?: string }) {
  const { t } = useTranslation()
  const shortcut = /Mac|iPhone|iPad/.test(navigator.platform) ? '⌘K' : 'Ctrl K'
  const { openSearch } = useSearch()
  return (
    <Button
      type="button"
      variant="outline"
      size={compact ? 'icon' : 'sm'}
      aria-label={t('search.title')}
      aria-keyshortcuts="Control+k Meta+k"
      className={cn('justify-start gap-2 text-muted-foreground', compact && 'justify-center', className)}
      onClick={openSearch}
    >
      <Search aria-hidden="true" className={cn('size-4 shrink-0', label && 'size-[18px]')} />
      {!compact && <>
        <span className="truncate sm:hidden">{t('ui:search')}</span>
        <span className="hidden truncate sm:inline">{label ?? t('ui:search')}</span>
        <kbd className="ml-auto hidden shrink-0 rounded border px-1.5 py-0.5 text-xs sm:inline">{shortcut}</kbd>
      </>}
    </Button>
  )
}
