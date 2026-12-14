import type { ReactNode } from 'react'
import { SearchTrigger } from '@/features/search/SearchTrigger'
import { AccountMenu } from './AccountMenu'
import { PanelLeft } from 'lucide-react'
import { useAuth } from '@/auth/useAuth'
import { Button } from '@/components/ui/button'
import { useTranslation } from 'react-i18next'

type AppHeaderProps = {
  /** Assistant button, shown inside the search field. */
  ask?: ReactNode
  projectContext?: ReactNode
  collapsed?: boolean
  onToggleSidebar?: () => void
}

export function AppHeader({ collapsed, onToggleSidebar, projectContext, ask }: AppHeaderProps) {
  const { t } = useTranslation()
  const { user, signOut } = useAuth()

  return (
    <header className="grid min-h-16 grid-cols-[minmax(0,1fr)_auto] items-center gap-x-3 gap-y-2 border-b bg-background px-3 py-2 sm:px-5 lg:grid-cols-[minmax(0,1fr)_min(36vw,31.25rem)_minmax(max-content,1fr)]">
      <div className="col-span-full flex min-w-0 items-center gap-2 sm:col-span-1">
        {onToggleSidebar && <Button
          variant="ghost"
          size="icon"
          className="size-10"
          aria-label={t(collapsed ? 'navigation.expandSidebar' : 'navigation.collapseSidebar')}
          aria-expanded={!collapsed}
          aria-controls="main-sidebar"
          onClick={onToggleSidebar}
        >
          <PanelLeft className="size-[18px]" />
        </Button>}
        {/* i18n-allow-next-line */}
        <span className="text-lg font-bold tracking-tight">TARAmisu</span>
        <span aria-hidden="true" className="ml-1 text-muted-foreground">/</span>
        {projectContext ?? <span className="text-sm sm:text-base">{t('navigation.projects')}</span>}
      </div>
      <div className="relative min-w-0 row-start-2 sm:col-span-full lg:col-span-1 lg:col-start-2 lg:row-start-1">
        <SearchTrigger label={t('search.title')} className={`h-10 w-full min-w-0 justify-start gap-2.5 rounded-lg bg-muted/40 px-3 text-sm font-normal ${ask ? 'pr-12 sm:pr-20' : ''}`} />
        {ask && <div className="absolute inset-y-0 right-1 flex items-center">{ask}</div>}
      </div>
      <div className="col-start-2 row-start-2 flex min-w-0 justify-end sm:row-start-1 lg:col-start-3">
        {user && (
          <AccountMenu name={user.name} email={user.email} onSignOut={() => void signOut()} />
        )}
      </div>
    </header>
  )
}
