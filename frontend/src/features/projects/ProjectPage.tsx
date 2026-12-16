import { useState } from 'react'
import { FolderOpen, Plus } from 'lucide-react'
import { useTranslation } from 'react-i18next'
import { Outlet, useParams } from 'react-router-dom'
import { Button } from '@/components/ui/button'
import { useProjectTree } from '../../api/queries/items'
import { useProject, useProjectAccess } from '../../api/queries/projects'
import { CreateItemDialog } from '../items/CreateItemDialog'
import { Crumb } from '../workspace/Crumb'
import { PageTabs } from '../workspace/PageTabs'

/** Project page at the top of the hierarchy, shown first when a project is opened; its subpages are child routes. */
export function ProjectPage() {
  const { t } = useTranslation()
  const { projectId = '' } = useParams()
  const { data: project } = useProject(projectId)
  const { canEdit } = useProjectAccess(projectId)
  const { data: items } = useProjectTree(projectId)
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
        {items?.length === 0 ? (
          <div className="flex max-w-3xl flex-col items-center gap-3 rounded-lg border border-dashed p-6 text-center text-sm text-muted-foreground">
            <FolderOpen aria-hidden="true" className="size-7" />
            <p>{t('workspace.emptyProject')}</p>
            {canEdit && <Button onClick={(event) => setFirstItemButton(event.currentTarget)}><Plus />{t('workspace.firstItem')}</Button>}
          </div>
        ) : <Outlet />}
      </div>
      {/* Outside the empty state, which disappears as soon as the new item is in the tree. */}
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
