import { AppLayout } from '@/components/layout/AppHeader'
import { AppSidebar } from '@/components/layout/AppSidebar'
import { SIDEBAR_ITEM, useSidebar } from '@/components/layout/useSidebar'
import { Button } from '@/components/ui/button'
import type { MembershipAccessCheck } from '@/features/project-settings/MembersSettings'
import { useState } from 'react'
import { Navigate, NavLink, Outlet, useLocation, useParams } from 'react-router-dom'
import { isNotFound } from '../api/errors'
import { useAuth } from '@/auth/useAuth'
import { useProject } from '../api/queries/projects'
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
  const [removalLocation, setRemovalLocation] = useState<string | null>(null)
  const checkingRemoval = removalLocation === key
  if (isNotFound(project.error)) {
    return checkingRemoval ? <Navigate to="/projects" replace /> : <NotFoundPage />
  }

  return (
    <AppLayout
      sidebar={sidebar}
      projectId={projectId}
      projectContext={<ProjectHeader project={project.data} settings />}
    >
      <AppSidebar open={sidebar.open} label={t('navigation.settings')}>
        <h2 className="mb-1 px-2.5 text-xs font-semibold tracking-wider text-muted-foreground uppercase">{t('navigation.settings')}</h2>
        {SECTIONS.map((s) => (
          <Button key={s.path} asChild variant="ghost" className={SIDEBAR_ITEM}>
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
    </AppLayout>
  )
}
