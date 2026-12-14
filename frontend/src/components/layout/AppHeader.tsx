import type { ReactNode } from 'react'
import { SearchTrigger } from '@/features/search/SearchTrigger'
import { LanguageSelector } from './LanguageSelector'
import { ThemeToggle } from '@/features/theme/ThemeToggle'
import { AccountMenu } from './AccountMenu'
import { PanelLeft, LogIn } from 'lucide-react'
import { useAuth } from '@/auth/useAuth'
import { Button } from '@/components/ui/button'
import { useTranslation } from 'react-i18next'

type AppHeaderProps = {
  children?: ReactNode
  projectContext?: ReactNode
  collapsed?: boolean
  onToggleSidebar?: () => void
}

export function AppHeader({ collapsed, onToggleSidebar, projectContext, children }: AppHeaderProps) {
  const { t } = useTranslation()
  const { status, user, signIn, signOut } = useAuth()

  return (
    <header className="grid min-h-16 grid-cols-[minmax(0,1fr)_auto] items-center gap-x-3 gap-y-2 border-b bg-background px-3 py-2 sm:px-5 lg:grid-cols-[minmax(0,1fr)_min(42vw,31.25rem)_minmax(0,1fr)]">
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
      <div className="min-w-0 row-start-2 sm:col-span-full lg:col-span-1 lg:col-start-2 lg:row-start-1">
        <SearchTrigger label={t('search.title')} className="h-10 w-full min-w-0 justify-start gap-2.5 rounded-lg bg-muted/40 px-3 text-sm font-normal" />
      </div>
      <div className="col-start-2 row-start-2 sm:row-start-1 flex min-w-0 flex-wrap items-center justify-end gap-2 lg:col-start-3">
        {status === 'authenticated' && user ? (
          <AccountMenu name={user.name} email={user.email} onSignOut={() => void signOut()} />
        ) : (
          <>
            <LanguageSelector />
            <ThemeToggle />
            <Button size="sm" variant="outline" aria-label={t('navigation.signIn')}
              onClick={() => void signIn(location.pathname + location.search + location.hash)}>
              <LogIn />
              <span className="hidden sm:inline">{t('navigation.signIn')}</span>
            </Button>
          </>
        )}
      </div>
      {children && <div className="col-span-full flex min-w-0 flex-wrap items-center gap-x-4 gap-y-2 border-t pt-2">{children}</div>}
    </header>
  )
}
