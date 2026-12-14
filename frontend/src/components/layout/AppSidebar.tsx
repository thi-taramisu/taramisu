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
  resizeLabel?: string
  /** Adds the link to the settings of this project. */
  projectId?: string
  /** Page-specific entries above the links shown on every page. */
  footer?: ReactNode
  children: ReactNode
}

/** The one sidebar of the app: project list, workspace and settings only differ in its content. */
export function AppSidebar({ open, label, resizeLabel, projectId, footer, children }: AppSidebarProps) {
  const { t } = useTranslation()
  return (
    <div className={open ? 'contents' : 'hidden'}>
      <ResizableSidebar
        id="main-sidebar"
        label={label}
        resizeLabel={resizeLabel ?? t('navigation.resizeSidebar')}
        className="flex flex-col bg-sidebar p-3 text-sidebar-foreground max-sm:absolute max-sm:inset-0 max-sm:z-20 max-sm:w-full!"
      >
        <div className="flex-1">{children}</div>
        <div className="sticky -bottom-3 -mb-3 shrink-0 bg-sidebar pt-3 pb-3">
          <div className="border-t pt-2">
            {projectId && (
              <Button asChild variant="ghost" className={`${SIDEBAR_ITEM} aria-[current=page]:bg-sidebar-accent aria-[current=page]:font-medium`}>
                <NavLink to={`/projects/${projectId}/settings`}>
                  <Settings className="size-[18px] text-muted-foreground" />
                  {t('navigation.settings')}
                </NavLink>
              </Button>
            )}
            {footer}
            {([
              ['navigation.documentation', Book, '/docs/'],
              ['navigation.feedback', MessageSquare, 'https://github.com/thi-taramisu/taramisu/issues/new/choose'],
            ] as const).map(([key, Icon, href]) => (
              <Button key={key} asChild variant="ghost" className={SIDEBAR_ITEM}>
                <a href={href} target="_blank" rel="noopener noreferrer">
                  <Icon className="size-[18px] text-muted-foreground" />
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
