import type { ReactNode } from 'react'
import { useTranslation } from 'react-i18next'
import { Book, MessageSquare, Settings } from 'lucide-react'
import { NavLink } from 'react-router-dom'
import { Button } from '@/components/ui/button'
import { ResizableSidebar } from '@/features/workspace/ResizableSidebar'
import { SIDEBAR_ITEM } from './useSidebar'

type AppSidebarProps = {
  open: boolean
  label: string
  reservedWidth?: number
  resizeLabel?: string
  /** Adds the link to the settings of this project. */
  projectId?: string
  children: ReactNode
}

/** The one sidebar of the app: project list, workspace and settings only differ in its content. */
export function AppSidebar({ open, label, resizeLabel, reservedWidth, projectId, children }: AppSidebarProps) {
  const { t } = useTranslation()
  return (
    <div id="main-sidebar" className={open ? 'contents' : 'hidden'}>
      <ResizableSidebar
        reservedWidth={reservedWidth}
        label={label}
        resizeLabel={resizeLabel ?? t('navigation.resizeSidebar')}
        className="flex flex-col bg-sidebar p-3 pt-5 text-sidebar-foreground max-sm:absolute max-sm:inset-0 max-sm:z-20 max-sm:w-full!"
      >
        <div className="min-w-0 flex-1">{children}</div>
        <div className="sticky -bottom-3 -mb-3 shrink-0 bg-sidebar py-3">
          <div className="space-y-0.5 border-t pt-2">
            {projectId && (
              <Button asChild variant="ghost" className={SIDEBAR_ITEM}>
                <NavLink to={`/projects/${projectId}/settings`}>
                  <Settings className="size-4 text-muted-foreground" />
                  {t('navigation.settings')}
                </NavLink>
              </Button>
            )}
            {([
              ['navigation.documentation', Book, '/docs/'],
              ['navigation.feedback', MessageSquare, 'https://github.com/thi-taramisu/taramisu/issues/new/choose'],
            ] as const).map(([key, Icon, href]) => (
              <Button key={key} asChild variant="ghost" className={SIDEBAR_ITEM}>
                <a href={href} target="_blank" rel="noopener noreferrer">
                  <Icon className="size-4 text-muted-foreground" />
                  {t(key)}
                </a>
              </Button>
            ))}
          </div>
        </div>
      </ResizableSidebar>
    </div>
  )
}
