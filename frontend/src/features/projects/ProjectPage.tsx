import { useTranslation } from 'react-i18next'
import { Outlet, useParams } from 'react-router-dom'
import { useProject } from '../../api/queries/projects'
import { Crumb } from '../workspace/Crumb'
import { PageTabs } from '../workspace/PageTabs'

/** Project page at the top of the hierarchy, shown first when a project is opened; its subpages are child routes. */
export function ProjectPage() {
  const { t } = useTranslation()
  const { projectId = '' } = useParams()
  const { data: project } = useProject(projectId)

  return (
    <div className="flex h-full flex-col gap-4">
      <nav aria-label={t('ui:breadcrumbs')} className="text-sm">
        <ol className="flex flex-wrap items-baseline gap-x-2 gap-y-1">
          <Crumb first label={project?.name ?? t('navigation.project')} />
        </ol>
      </nav>
      <div>
        <p className="text-xs uppercase text-muted-foreground">{t('navigation.project')}</p>
        <h1 className="text-xl font-semibold">{project?.name}</h1>
      </div>
      <PageTabs
        label={t('navigation.entityTabs', { type: t('navigation.project') })}
        tabs={[
          { path: '', label: t('navigation.tabs.coverage') },
          { path: 'risk-overview', label: t('navigation.tabs.riskOverview') },
        ]}
      />
      <div className="min-h-0 flex-1">
        <Outlet />
      </div>
    </div>
  )
}
