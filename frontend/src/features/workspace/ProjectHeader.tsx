import type { ReactNode } from 'react'
import { useTranslation } from 'react-i18next'
import { Link, NavLink } from 'react-router-dom'
import { AppHeader } from '@/components/layout/AppHeader'
import { useProject } from '../../api/queries/projects'

/** Adds project navigation and workspace controls to the shared header. */
export function ProjectHeader({ projectId, projectName, children }: { projectId: string; projectName?: string; children?: ReactNode }) {
  const { t } = useTranslation()
  const { data: project } = useProject(projectId)
  return (
    <AppHeader projectContext={<>
      <Link to="/projects" className="shrink-0 text-sm hover:underline">{t('navigation.projects')}</Link>
      <span aria-hidden="true" className="text-muted-foreground">/</span>
      <span className="truncate text-sm font-medium" title={projectName ?? project?.name}>{projectName ?? project?.name}</span>
    </>}>
      <NavLink
        to={`/projects/${projectId}/settings`}
        className={({ isActive }) => `rounded-md px-2 py-1 text-sm hover:bg-muted ${isActive ? 'bg-muted font-medium' : 'text-muted-foreground'}`}
      >
        {t('navigation.settings')}
      </NavLink>
      <Link to="/design-system/colors" className="rounded-md px-2 py-1 text-sm text-muted-foreground hover:bg-muted">{t('navigation.colourSchemes')}</Link>
      {children}
    </AppHeader>
  )
}
