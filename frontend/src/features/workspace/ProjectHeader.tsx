import type { ReactNode } from 'react'
import { useTranslation } from 'react-i18next'
import { Link } from 'react-router-dom'
import { AppHeader } from '@/components/layout/AppHeader'
import type { useSidebar } from '@/components/layout/useSidebar'
import { useProject } from '../../api/queries/projects'

/** Adds project navigation and workspace controls to the shared header. */
export function ProjectHeader({ projectId, projectName, sidebar, ask }: {
  projectId: string
  projectName?: string
  sidebar: ReturnType<typeof useSidebar>
  ask?: ReactNode
}) {
  const { t } = useTranslation()
  const { data: project } = useProject(projectId)
  return (
    <AppHeader collapsed={!sidebar.open} onToggleSidebar={sidebar.toggle} ask={ask} projectContext={<>
      <Link to="/projects" className="shrink-0 text-sm hover:underline">{t('navigation.projects')}</Link>
      <span aria-hidden="true" className="text-muted-foreground">/</span>
      <span className="truncate text-sm font-medium" title={projectName ?? project?.name}>{projectName ?? project?.name}</span>
    </>} />
  )
}
