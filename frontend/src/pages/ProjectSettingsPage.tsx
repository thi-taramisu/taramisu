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

export interface MembershipAccessCheck {
  checkingRemoval: boolean
  setCheckingRemoval: (checking: boolean) => void
}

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
      <div className="flex min-h-0 flex-1">
        <nav aria-label={t('navigation.settings')} className="w-56 shrink-0 space-y-1 border-r p-3">
          <Link to={`/projects/${projectId}`} className="mb-3 block text-sm text-muted-foreground hover:underline">
            ← {t('navigation.back')}
          </Link>
          <h2 className="mb-1 px-2 text-xs font-medium text-muted-foreground">{t('navigation.settings')}</h2>
          {SECTIONS.map((s) => (
            <NavLink
              key={s.path}
              to={s.path}
              end
              className={({ isActive }) =>
                `block rounded-md px-2 py-1 text-sm hover:bg-muted ${isActive ? 'bg-muted font-medium' : ''}`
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
