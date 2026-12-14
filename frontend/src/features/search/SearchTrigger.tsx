import { Search } from 'lucide-react'
import { useTranslation } from 'react-i18next'
import { Button } from '@/components/ui/button'
import { useSearch } from './SearchContext'

export function SearchTrigger() {
  const { t } = useTranslation()
  const shortcut = /Mac|iPhone|iPad/.test(navigator.platform) ? '⌘K' : 'Ctrl K'
  const { openSearch } = useSearch()
  return (
    <Button
      type="button"
      variant="ghost"
      aria-label={t('search.title')}
      aria-keyshortcuts="Control+k Meta+k"
      className="@container h-full min-w-0 flex-1 justify-start gap-2 rounded-md px-2 font-normal text-muted-foreground"
      onClick={openSearch}
    >
      <Search aria-hidden="true" className="size-[18px]" />
      <span className="truncate @min-[14rem]:hidden">{t('ui:search')}</span>
      <span className="hidden truncate @min-[14rem]:inline">{t('search.title')}</span>
      <kbd className="ml-auto hidden shrink-0 font-sans text-xs @min-[17rem]:inline">{shortcut}</kbd>
    </Button>
  )
}
