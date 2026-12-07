import { useTranslation } from 'react-i18next'
import { Archive, Book, FolderOpen, MessageSquare } from 'lucide-react'
import { Button } from '@/components/ui/button'

type AppSidebarProps = {
  collapsed: boolean
  activeView: 'projects' | 'archive'
  onShowProjects: () => void
  onShowArchive: () => void
  children: React.ReactNode
  archiveCount: number
}

export function AppSidebar({
  collapsed,
  activeView,
  onShowProjects,
  onShowArchive,
  children,
  archiveCount,
}: AppSidebarProps) {
  const { t } = useTranslation()
  const sidebarButton = `h-10 w-full gap-3 font-normal ${collapsed ? 'justify-center px-0' : 'justify-center px-0 sm:justify-start sm:px-2.5'}`
  return (
    <aside
      id="main-sidebar"
      aria-label={t('navigation.sidebar')}
      className={`flex shrink-0 flex-col border-r bg-sidebar p-2 sm:p-3 transition-[width] duration-200 ${
        collapsed ? 'w-16' : 'w-14 sm:w-48 2xl:w-64'
      }`}
    >
      <nav aria-label={t('navigation.mainNavigation')} className="flex flex-1 flex-col">
        <Button
          type="button"
          variant={activeView === 'projects' ? 'secondary' : 'ghost'}
          className={sidebarButton}
          onClick={onShowProjects}
          aria-label={t('navigation.projects')}
          aria-pressed={activeView === 'projects'}
          title={collapsed ? t('navigation.projects') : undefined}
        >
          <FolderOpen className="size-[18px]" />
          {!collapsed && <span className="hidden sm:inline">{t('navigation.allProjects')}</span>}
        </Button>

        {!collapsed && <div className="mt-8 hidden min-w-0 sm:block">{children}</div>}
        <div className="sticky bottom-0 mt-auto shrink-0 bg-sidebar pt-3">
          <div className="border-t pt-2">
            <Button
              type="button"
              variant={activeView === 'archive' ? 'secondary' : 'ghost'}
              className={sidebarButton}
              onClick={onShowArchive}
              aria-label={t('navigation.archive')}
              aria-pressed={activeView === 'archive'}
              title={t('navigation.archive')}
            >
              <Archive className="size-[18px] text-muted-foreground" />
              {!collapsed && (
                <>
                  <span className="hidden sm:inline">{t('navigation.archive')}</span>
                  <small className="ml-auto hidden text-xs tabular-nums text-muted-foreground sm:inline">{archiveCount}</small>
                </>
              )}
            </Button>
            {([
              ['navigation.documentation', Book, '/docs/'],
              ['navigation.feedback', MessageSquare, 'https://github.com/thi-taramisu/taramisu/issues/new/choose'],
            ] as const).map(([label, Icon, href]) => (
              <Button key={label} asChild variant="ghost" className={sidebarButton}>
                <a href={href} target="_blank" rel="noopener noreferrer" aria-label={t(label)} title={t(label)}>
                  <Icon className="size-[18px] text-muted-foreground" />
                  {!collapsed && <span className="hidden sm:inline">{t(label)}</span>}
                </a>
              </Button>
            ))}
          </div>
        </div>
      </nav>
    </aside>
  )
}
