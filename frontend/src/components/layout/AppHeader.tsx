import type { ReactNode } from 'react'
import { LogIn, LogOut, Menu, UserCircle } from 'lucide-react'
import { useAuth } from '@/auth/useAuth'
import { Button } from '@/components/ui/button'
import { LanguageSelector } from './LanguageSelector'
import { useTranslation } from 'react-i18next'
import { ThemeToggle } from '@/features/theme/ThemeToggle'

type AppHeaderProps = {
  collapsed: boolean
  onToggleSidebar: () => void
  children?: ReactNode
}

/** Top bar of the start page; page-specific controls go into `children` before the account controls. */
export function AppHeader({ collapsed, onToggleSidebar, children }: AppHeaderProps) {
  const { t } = useTranslation()
  const { status, user, signIn, signOut } = useAuth()

  return (
    <header className="flex min-h-16 flex-wrap items-center gap-2 border-b px-4 py-2 sm:gap-4">
      <Button
        variant="ghost"
        size="icon"
        aria-label={t(collapsed ? 'navigation.expandSidebar' : 'navigation.collapseSidebar')}
        aria-expanded={!collapsed}
        aria-controls="main-sidebar"
        onClick={onToggleSidebar}
      >
        <Menu />
      </Button>
      {/* i18n-allow-next-line */}
      <span className="text-xl font-semibold">TARAmisu</span>
      <div className="ml-auto flex min-w-0 max-w-full flex-wrap items-center justify-end gap-3">
        <LanguageSelector />
        <ThemeToggle />
        {children}
        {status === 'authenticated' && user ? (
          <>
            <span className="flex min-w-0 items-center gap-1.5 text-sm text-muted-foreground" title={user.email}>
              <UserCircle className="size-4 shrink-0" />
              <span className="truncate">{user.name}</span>
            </span>
            <Button type="button" variant="outline" size="sm" onClick={() => void signOut()}>
              <LogOut className="size-4" />
              {t('navigation.signOut')}
            </Button>
          </>
        ) : (
          // Back to this page after signing in, as after a sign-out in another tab.
          <Button
            type="button"
            variant="outline"
            size="sm"
            onClick={() => void signIn(`${window.location.pathname}${window.location.search}${window.location.hash}`)}
          >
            <LogIn className="size-4" />
            {t('navigation.signIn')}
          </Button>
        )}
      </div>
    </header>
  )
}
