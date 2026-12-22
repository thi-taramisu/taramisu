import { useTranslation } from 'react-i18next'
import { Link, useLocation } from 'react-router-dom'
import { useProject } from '../../api/queries/projects'
import { projectSearch } from './entities'

/** One step of the breadcrumbs: a link, or the current page without `to`. */
export function Crumb({ label, to, first = false }: { label: string; to?: string; first?: boolean }) {
  return (
    <li className="flex min-w-0 max-w-full items-baseline gap-2">
      {!first && <span aria-hidden="true" className="text-muted-foreground">/</span>}
      {to === undefined ? (
        <span aria-current="page" className="min-w-0 font-medium wrap-anywhere">{label}</span>
      ) : (
        <Link
          to={to}
          className="min-w-0 text-muted-foreground underline-offset-4 hover:underline focus-visible:outline-ring focus-visible:outline-2 wrap-anywhere"
        >
          {label}
        </Link>
      )}
    </li>
  )
}

/** First step of all breadcrumbs in the workspace: the project page at the top of the hierarchy. */
export function ProjectCrumb({ projectId }: { projectId: string }) {
  const { t } = useTranslation()
  const { search } = useLocation()
  const { data: project } = useProject(projectId)
  return <Crumb first label={project?.name ?? t('navigation.project')} to={`/projects/${projectId}${projectSearch(search)}`} />
}
