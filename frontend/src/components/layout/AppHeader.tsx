import { Menu, PanelLeftClose, PanelLeftOpen, X } from 'lucide-react'
import type { ReactNode } from 'react'
import { useTranslation } from 'react-i18next'
import { useAssistantEnabled } from '@/api/queries/assistant'
import { useAuth } from '@/auth/useAuth'
import { Button } from '@/components/ui/button'
import { AssistantPanel } from '@/features/assistant/AssistantPanel'
import { AssistantToggle } from '@/features/assistant/AssistantToggle'
import { usePanelOpen } from '@/features/workspace/usePanelOpen'
import { ArchivedProjectBanner } from '@/features/projects/ArchivedProjectBanner'
import { SearchTrigger } from '@/features/search/SearchTrigger'
import { cn } from '@/lib/utils'
import { AccountMenu } from './AccountMenu'
import { Logo } from './Logo'
import type { useSidebar } from './useSidebar'

type Sidebar = ReturnType<typeof useSidebar>

type AppLayoutProps = {
  sidebar: Sidebar
  projectId?: string
  projectContext?: ReactNode
  detailsToggle?: ReactNode
  workspaceAsk?: ReactNode
  notice?: ReactNode
  children: ReactNode
}

export function AppLayout({ sidebar, projectId, projectContext, detailsToggle, workspaceAsk, notice, children }: AppLayoutProps) {
  const assistantEnabled = useAssistantEnabled()
  const enabled = assistantEnabled && !detailsToggle
  const [open, setOpen] = usePanelOpen('taramisu.assistant.open', false)

  return (
    <div className="flex h-dvh flex-col">
      <AppHeader
        sidebar={sidebar}
        projectContext={projectContext}
        detailsToggle={detailsToggle}
        ask={workspaceAsk ?? (enabled && <AssistantToggle open={open} onToggle={() => setOpen(!open)} />)}
      />
      {projectId && <ArchivedProjectBanner projectId={projectId} />}
      {notice}
      <div className={cn(
        'relative flex min-h-0 flex-1',
        // Keep the editor mounted while the assistant uses its space on narrow screens.
        enabled && open && (sidebar.open
          ? 'max-lg:[&>main]:hidden max-lg:[&>aside]:flex-1'
          : 'max-md:[&>main]:hidden max-md:[&>aside]:flex-1'),
      )}>
        {children}
        {enabled && <AssistantPanel open={open} onClose={() => setOpen(false)} projectId={projectId} />}
      </div>
    </div>
  )
}

function SidebarToggle({ sidebar }: { sidebar: Sidebar }) {
  const { t } = useTranslation()
  const label = t(sidebar.open ? 'navigation.collapseSidebar' : 'navigation.expandSidebar')
  const Icon = sidebar.phone
    ? (sidebar.open ? X : Menu)
    : (sidebar.open ? PanelLeftClose : PanelLeftOpen)

  return (
    <Button
      variant="ghost"
      size="icon"
      className="size-8 shrink-0 text-muted-foreground not-hover:aria-expanded:bg-transparent max-sm:order-first"
      aria-label={label}
      title={label}
      aria-expanded={sidebar.open}
      aria-controls="main-sidebar"
      onClick={sidebar.toggle}
    >
      <Icon className="size-5 sm:size-4" />
    </Button>
  )
}

type AppHeaderProps = {
  detailsToggle?: ReactNode
  ask?: ReactNode
  projectContext?: ReactNode
  sidebar?: Sidebar
}

export function AppHeader({ sidebar, projectContext, detailsToggle, ask }: AppHeaderProps) {
  const { t } = useTranslation()
  const { user, signOut } = useAuth()

  return (
    <header className="grid min-h-15 grid-cols-[minmax(0,1fr)_auto] items-center gap-x-3 gap-y-2 border-b bg-header px-3 py-2 sm:grid-cols-[1fr_min(36vw,28rem)_minmax(max-content,1fr)] sm:px-5">
      <div className={cn(
        'col-span-full flex min-w-0 items-center gap-2 sm:col-span-1 sm:gap-3',
        detailsToggle ? 'sm:min-w-[min(26rem,calc(64vw-11rem))]' : 'sm:min-w-[min(33rem,calc(64vw-7rem))]',
      )}>
        <Logo className="h-2.5 w-auto shrink-0 sm:h-3" />
        {sidebar && <SidebarToggle sidebar={sidebar} />}
        <span aria-hidden="true" className="h-5 w-px shrink-0 bg-border" />
        {projectContext ?? <span className="text-sm font-medium">{t('navigation.projects')}</span>}
      </div>
      <div className="row-start-2 flex h-9 min-w-0 items-center rounded-lg border bg-header-muted/45 p-0.5 sm:col-start-2 sm:row-start-1">
        <SearchTrigger />
        {ask && <>
          <span aria-hidden="true" className="mx-0.5 h-4 w-px shrink-0 bg-border" />
          {ask}
        </>}
      </div>
      <div className="col-start-2 row-start-2 flex items-center justify-end gap-2 sm:gap-3 sm:col-start-3 sm:row-start-1">
        {user && (
          <AccountMenu name={user.name} email={user.email} onSignOut={() => void signOut()} />
        )}
        {detailsToggle && <>
          {user && <span aria-hidden="true" className="h-5 w-px shrink-0 bg-border" />}
          {detailsToggle}
        </>}
      </div>
    </header>
  )
}
