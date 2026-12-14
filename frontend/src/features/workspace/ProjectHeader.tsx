import type { Project } from '@/api/models/project'
import { useTranslation } from 'react-i18next'
import { Link, useParams } from 'react-router-dom'
import { ProjectImage } from '../projects/ProjectImage'

const projectStep = 'flex min-w-0 items-center gap-1 @[22rem]:gap-2'
const parentLink = 'rounded-sm text-muted-foreground underline-offset-4 hover:text-foreground hover:underline focus-visible:outline-2 focus-visible:outline-ring'

/** Stack the project path on narrow screens so the name has its own line. */
export function ProjectHeader({ project, settings }: { project?: Project; settings?: boolean }) {
  const { t } = useTranslation()
  const { projectId } = useParams()
  const name = project?.name ?? t('ui:loading')
  const projectLabel = (
    <>
      {project && <ProjectImage projectId={project.id} image={project.image} className="size-4 rounded-md @[22rem]:size-5" />}
      <span className="truncate">{name}</span>
    </>
  )
  const separator = <span aria-hidden="true" className="text-base leading-none text-muted-foreground/65">›</span>

  return (
    <nav aria-label={t('navigation.projects')} className="@container min-w-0 flex-1 text-sm">
      <ol className="flex items-center gap-1.5 @[22rem]:gap-2.5 @max-[14rem]:flex-col @max-[14rem]:items-start @max-[14rem]:gap-0">
        <li className="shrink-0 @max-[14rem]:text-xs">
          <Link to="/projects" className={parentLink}>{t('navigation.projects')}</Link>
        </li>
        <li className="flex min-w-0 max-w-full items-center gap-1.5 @[22rem]:gap-2.5">
          <span className="flex @max-[14rem]:hidden">{separator}</span>
          {settings ? (
            <Link to={`/projects/${projectId}`} title={name} className={`${parentLink} ${projectStep}`}>
              {projectLabel}
            </Link>
          ) : (
            <div aria-current="true" title={name} className={`${projectStep} font-medium`}>
              {projectLabel}
            </div>
          )}
        </li>
        {settings && (
          <li className="flex shrink-0 items-center gap-1.5 @[22rem]:gap-2.5 font-medium @max-[17rem]:sr-only">
            {separator}
            <span aria-current="true">{t('navigation.settings')}</span>
          </li>
        )}
      </ol>
    </nav>
  )
}
