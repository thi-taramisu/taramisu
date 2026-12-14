import type { MembershipAccessCheck } from '@/features/project-settings/MembersSettings'
import { useState } from 'react'
import { Link, Navigate, NavLink, Outlet, useLocation, useParams } from 'react-router-dom'
import { isNotFound } from '../api/errors'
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
  const [removalLocation, setRemovalLocation] = useState<string | null>(null)
  const checkingRemoval = removalLocation === key
  if (isNotFound(project.error)) {
    return checkingRemoval ? <Navigate to="/projects" replace /> : <NotFoundPage />
  }

  return (
    <div className="flex h-screen flex-col">
      <ProjectHeader projectId={projectId} />
      <ArchivedProjectBanner projectId={projectId} />
      <div className="flex min-h-0 flex-1 flex-col sm:flex-row">
        <nav aria-label={t('navigation.settings')} className="flex shrink-0 flex-wrap items-center gap-1 border-b bg-sidebar p-3 text-sidebar-foreground sm:block sm:w-48 2xl:w-64 sm:space-y-1 sm:border-r sm:border-b-0">
          <Link to={`/projects/${projectId}`} className="mr-auto block sm:mb-3 text-sm text-muted-foreground hover:underline">
            ← {t('navigation.back')}
          </Link>
          <h2 className="sr-only sm:not-sr-only sm:mb-1 sm:px-2 text-xs font-semibold tracking-wider text-muted-foreground uppercase">{t('navigation.settings')}</h2>
          {SECTIONS.map((s) => (
            <NavLink
              key={s.path}
              to={s.path}
              end
              className={({ isActive }) =>
                `block rounded-md px-2.5 py-2 text-sm hover:bg-sidebar-accent ${isActive ? 'bg-sidebar-accent font-medium' : ''}`
              }
            >
              {t(s.label)}
            </NavLink>
          ))}
        </nav>
        <main className="min-w-0 flex-1 overflow-y-auto p-6">
          <Outlet context={{
            checkingRemoval,
            setCheckingRemoval: (checking) => setRemovalLocation((current) => checking ? key : current === key ? null : current),
          } satisfies MembershipAccessCheck} />
        </main>
      </div>
    </div>
  )
}
