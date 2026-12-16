import { useState } from 'react'
import { useTranslation } from 'react-i18next'
import { Outlet, useParams } from 'react-router-dom'
import { useProject, useProjectAccess } from '../../api/queries/projects'
import { CreateItemDialog } from '../items/CreateItemDialog'
import { Crumb } from '../workspace/Crumb'
import { PageTabs } from '../workspace/PageTabs'
import type { ProjectPageContext } from './EmptyProject'

/** Project page at the top of the hierarchy, shown first when a project is opened; its subpages are child routes. */
export function ProjectPage() {
  const { t } = useTranslation()
  const { projectId = '' } = useParams()
  const { data: project } = useProject(projectId)
  const { canEdit } = useProjectAccess(projectId)
  const [firstItemButton, setFirstItemButton] = useState<HTMLButtonElement | null>(null)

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
        <Outlet context={{ defineFirstItem: canEdit ? setFirstItemButton : undefined } satisfies ProjectPageContext} />
      </div>
      {/* Not in the tab with the button, which disappears as soon as the new item is in the tree. */}
      {firstItemButton && project && (
        <CreateItemDialog
          projectId={projectId}
          projectName={project.name}
          open
          returnFocusTo={firstItemButton}
          onOpenChange={(open) => { if (!open) setFirstItemButton(null) }}
        />
      )}
    </div>
  )
}
