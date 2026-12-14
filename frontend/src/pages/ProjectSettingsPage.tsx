import { AppSidebar } from '@/components/layout/AppSidebar'
import { SIDEBAR_ITEM, useSidebar } from '@/components/layout/useSidebar'
import { Button } from '@/components/ui/button'
import type { MembershipAccessCheck } from '@/features/project-settings/MembersSettings'
import { useState } from 'react'
import { Link, Navigate, NavLink, Outlet, useLocation, useParams } from 'react-router-dom'
import { isNotFound } from '../api/errors'
import { useAssistantEnabled } from '@/api/queries/assistant'
import { AssistantPanel } from '@/features/assistant/AssistantPanel'
import { AssistantToggle } from '@/features/assistant/AssistantToggle'
import { useAssistantOpen } from '@/features/assistant/useAssistantOpen'
import { useAuth } from '@/auth/useAuth'
import { useProject } from '../api/queries/projects'
import { ArchivedProjectBanner } from '../features/projects/ArchivedProjectBanner'
import { ProjectHeader } from '../features/workspace/ProjectHeader'
import { NotFoundPage } from './NotFoundPage'
import { useTranslation } from 'react-i18next'

const SECTIONS = [
  { path: '', label: 'navigation.general' },
  { path: 'members', label: 'navigation.members' },
]

/** Project settings with "General" and "Members" sections as child routes. */
export function ProjectSettingsPage() {
  const { user } = useAuth()
  return <ProjectSettings key={user?.sub} />
}

function ProjectSettings() {
  const { t } = useTranslation()
  const { projectId = '' } = useParams()
  const project = useProject(projectId)
  const { key } = useLocation()
  const sidebar = useSidebar()
  const [assistantOpen, setAssistantOpen] = useAssistantOpen()
  const assistantEnabled = useAssistantEnabled()
  const [removalLocation, setRemovalLocation] = useState<string | null>(null)
  const checkingRemoval = removalLocation === key
  if (isNotFound(project.error)) {
    return checkingRemoval ? <Navigate to="/projects" replace /> : <NotFoundPage />
  }

  return (
    <div className="flex h-screen flex-col">
      <ProjectHeader
        projectId={projectId}
        sidebar={sidebar}
        ask={assistantEnabled && <AssistantToggle open={assistantOpen} onToggle={() => setAssistantOpen(!assistantOpen)} />}
      />
      <ArchivedProjectBanner projectId={projectId} />
      <div className="relative flex min-h-0 flex-1">
        <AppSidebar open={sidebar.open} projectId={projectId} label={t('navigation.settings')}>
          <Link to={`/projects/${projectId}`} className="mb-3 block px-2.5 text-sm text-muted-foreground hover:underline">
            ← {t('navigation.back')}
          </Link>
          <h2 className="mb-1 px-2.5 text-xs font-semibold tracking-wider text-muted-foreground uppercase">{t('navigation.settings')}</h2>
          {SECTIONS.map((s) => (
            <Button key={s.path} asChild variant="ghost" className={`${SIDEBAR_ITEM} aria-[current=page]:bg-sidebar-accent aria-[current=page]:font-medium`}>
              <NavLink to={s.path} end>{t(s.label)}</NavLink>
            </Button>
          ))}
        </AppSidebar>
        <main className="min-w-0 flex-1 overflow-y-auto p-6">
          <Outlet context={{
            checkingRemoval,
            setCheckingRemoval: (checking) => setRemovalLocation((current) => checking ? key : current === key ? null : current),
          } satisfies MembershipAccessCheck} />
        </main>
        {assistantEnabled && <AssistantPanel open={assistantOpen} onClose={() => setAssistantOpen(false)} projectId={projectId} />}
      </div>
    </div>
  )
}
