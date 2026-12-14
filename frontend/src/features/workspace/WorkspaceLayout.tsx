import { useState } from 'react'
import { PanelLeft } from 'lucide-react'
import { matchPath, Outlet, useLocation, useNavigate, useParams, useSearchParams } from 'react-router-dom'
import { Button } from '@/components/ui/button'
import { Label } from '@/components/ui/label'
import { Switch } from '@/components/ui/switch'
import { NotFoundPage } from '../../pages/NotFoundPage'
import { AssistantPanel } from '../assistant/AssistantPanel'
import { AssistantToggle } from '../assistant/AssistantToggle'
import { useAssistantOpen } from '../assistant/useAssistantOpen'
import { useAssistantEnabled } from '../../api/queries/assistant'
import { isNotFound } from '../../api/errors'
import { canShowElements } from '../../api/projectFeatures'
import type { EntityType, TreeNode } from '../../api/models/tree'
import { useAssetsWithoutProperties, useProjectTree } from '../../api/queries/items'
import { useProject, useProjectAccess } from '../../api/queries/projects'
import { DeleteItemDialog } from '../items/DeleteItemDialog'
import { ArchivedProjectBanner } from '../projects/ArchivedProjectBanner'
import { findNodePath } from './entities'
import { Filetree } from './Filetree'
import { NewElementMenu } from './NewElementMenu'
import { ProjectHeader } from './ProjectHeader'
import { ResizableSidebar } from './ResizableSidebar'
import { useTreeLinkToast } from './useTreeLinkToast'
import { useTranslation } from 'react-i18next'

/** Project workspace from the Concept 2 wireframes: header with graph toggle, element tree, content, assistant. */
export function WorkspaceLayout() {
  const { t } = useTranslation()
  const { projectId = '' } = useParams()
  const [searchParams, setSearchParams] = useSearchParams()
  const graphView = searchParams.get('view') === 'graph'
  const [assistantOpen, setAssistantOpen] = useAssistantOpen()
  const assistantEnabled = useAssistantEnabled()
  const project = useProject(projectId)
  const tree = useProjectTree(projectId, { enabled: Boolean(project.data) })
  const { canEdit } = useProjectAccess(projectId)
  const linkFromTree = useTreeLinkToast(projectId)
  // Loaded up front, so the drag can rule them out as targets; until they are loaded the link request checks it.
  // Only where the project shows assets, as elsewhere the loaded list would add a count to the Assets tab.
  const withoutProperties = useAssetsWithoutProperties(projectId, tree.data?.map((item) => item.id) ?? [], { enabled: canEdit && canShowElements(projectId, 'assets') })
  const [deleting, setDeleting] = useState<TreeNode>()
  const { pathname, key } = useLocation()
  const [treeLocation, setTreeLocation] = useState<string | null>(null)
  const treeOpen = treeLocation === key
  const navigate = useNavigate()

  /** Leaves the page only if it shows the deleted item or an element of it. */
  function leaveDeletedItem(item: TreeNode) {
    const page = matchPath('/projects/:projectId/:type/:entityId/*', pathname)?.params
    if (page && findNodePath(page.type as EntityType, page.entityId ?? '', [item])) navigate(`/projects/${projectId}`)
  }

  // A deleted or unknown project has no workspace.
  if (isNotFound(project.error)) return <NotFoundPage />

  return (
    <div className="flex h-screen flex-col">
      <ProjectHeader projectId={projectId} projectName={project.data?.name ?? t('ui:loading')}>
        <Button type="button" variant="ghost" size="sm" className="sm:hidden"
          aria-controls="workspace-tree" aria-expanded={treeOpen}
          onClick={() => setTreeLocation(treeOpen ? null : key)}>
          <PanelLeft />{t('navigation.projectElements')}
        </Button>
        <Switch
          id="graph-view"
          checked={graphView}
          onCheckedChange={(checked) => {
            const next = new URLSearchParams(searchParams)
            if (checked) next.set('view', 'graph')
            else next.delete('view')
            setSearchParams(next)
          }}
        />
        <Label htmlFor="graph-view">{t('navigation.graph')}</Label>
        {assistantEnabled && (
          <AssistantToggle open={assistantOpen} onToggle={() => setAssistantOpen(!assistantOpen)} />
        )}
      </ProjectHeader>
      <ArchivedProjectBanner projectId={projectId} />
      {/* Without the project nothing can be edited, so a failed load must not look like a read-only project. */}
      {project.isError && (
        <div className="flex items-center gap-2 border-b px-4 py-2">
          <p role="alert" className="text-sm text-destructive">{t('ui:theProjectCouldNotBeLoadedSoItCannotBeEdited')}</p>
          <Button variant="outline" size="sm" onClick={() => void project.refetch()}>{t('ui:retry')}</Button>
        </div>
      )}
      <div className="relative flex min-h-0 flex-1">
        <div id="workspace-tree" className={treeOpen ? 'contents' : 'hidden sm:contents'}>
          <ResizableSidebar label={t('navigation.projectElements')} resizeLabel={t('navigation.resizeProjectElements')} className="max-h-[50dvh] max-sm:absolute max-sm:inset-x-0 max-sm:top-0 max-sm:z-20 max-sm:w-full! border-b bg-sidebar p-2 text-sidebar-foreground sm:max-h-none sm:border-b-0 sm:p-3">
            <div className="mb-1 flex items-center justify-between gap-2 px-1.5">
              <h2 className="text-xs font-semibold tracking-wider text-muted-foreground uppercase">{t('navigation.projectElements')}</h2>
              <NewElementMenu projectId={projectId} projectName={project.data?.name ?? t('search.types.projects')} disabled={!canEdit} />
            </div>
            {tree.data ? (
              <Filetree
                nodes={tree.data}
                projectId={projectId}
                onLink={canEdit ? linkFromTree : undefined}
                onDelete={canEdit ? setDeleting : undefined}
                canLinkTo={(target) => target.type !== 'assets' || !withoutProperties.has(target.id)}
              />
            ) : (
              <p className="px-2 py-3 text-sm text-muted-foreground">{tree.isError ? t('ui:loadElementsError') : t('ui:loading')}</p>
            )}
          </ResizableSidebar>
        </div>
        {/* relative keeps absolutely positioned content such as sr-only text inside the scroll area; it would extend the page otherwise. */}
        <main className="relative min-w-0 flex-1 overflow-y-auto p-6">
          {project.data ? <Outlet /> : <output>{t('ui:loading')}</output>}
        </main>
        {assistantEnabled && <AssistantPanel open={assistantOpen} onClose={() => setAssistantOpen(false)} projectId={projectId} />}
      </div>
      {deleting && (
        <DeleteItemDialog
          projectId={projectId}
          item={deleting}
          open
          onOpenChange={(open) => { if (!open) setDeleting(undefined) }}
          onDeleted={() => leaveDeletedItem(deleting)}
        />
      )}
    </div>
  )
}
