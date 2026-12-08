import { useState } from 'react'
import { matchPath, Outlet, useLocation, useNavigate, useParams, useSearchParams } from 'react-router-dom'
import { Bot } from 'lucide-react'
import { Button } from '@/components/ui/button'
import { Label } from '@/components/ui/label'
import { Switch } from '@/components/ui/switch'
import { NotFoundPage } from '../../pages/NotFoundPage'
import { AssistantPanel } from '../assistant/AssistantPanel'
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

const ASSISTANT_KEY = 'taramisu.assistant.open'

function loadAssistantOpen(): boolean {
  try {
    return localStorage.getItem(ASSISTANT_KEY) === '1'
  } catch {
    return false
  }
}

/** Project workspace from the Concept 2 wireframes: header with graph toggle, element tree, content, assistant. */
export function WorkspaceLayout() {
  const { t } = useTranslation()
  const { projectId = '' } = useParams()
  const [searchParams, setSearchParams] = useSearchParams()
  const graphView = searchParams.get('view') === 'graph'
  const [assistantOpen, setAssistantOpenState] = useState(loadAssistantOpen)
  const assistantEnabled = useAssistantEnabled()

  function setAssistantOpen(open: boolean) {
    setAssistantOpenState(open)
    try {
      localStorage.setItem(ASSISTANT_KEY, open ? '1' : '0')
    } catch {
      // Storage unavailable: the panel state is just not remembered.
    }
  }
  const project = useProject(projectId)
  const tree = useProjectTree(projectId, { enabled: Boolean(project.data) })
  const { canEdit } = useProjectAccess(projectId)
  const linkFromTree = useTreeLinkToast(projectId)
  // Loaded up front, so the drag can rule them out as targets; until they are loaded the link request checks it.
  // Only where the project shows assets, as elsewhere the loaded list would add a count to the Assets tab.
  const withoutProperties = useAssetsWithoutProperties(projectId, tree.data?.map((item) => item.id) ?? [], { enabled: canEdit && canShowElements(projectId, 'assets') })
  const [deleting, setDeleting] = useState<TreeNode>()
  const { pathname } = useLocation()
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
          <Button size="sm" variant={assistantOpen ? 'secondary' : 'ghost'} aria-pressed={assistantOpen}
            onClick={() => setAssistantOpen(!assistantOpen)}>
            <Bot /> {t('navigation.assistant')}
          </Button>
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
      <div className="flex min-h-0 flex-1">
        <ResizableSidebar label={t('navigation.projectElements')} resizeLabel={t('navigation.resizeProjectElements')} className="bg-sidebar p-2 text-sidebar-foreground">
          <div className="mb-1 flex items-center justify-between gap-2 px-1.5">
            <h2 className="text-xs font-medium text-muted-foreground">{t('navigation.projectElements')}</h2>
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
        {/* relative keeps absolutely positioned content such as sr-only text inside the scroll area; it would extend the page otherwise. */}
        <main className="relative min-w-0 flex-1 overflow-y-auto p-6">
          {project.data ? <Outlet /> : <output>{t('ui:loading')}</output>}
        </main>
        {assistantEnabled && <AssistantPanel open={assistantOpen} onClose={() => setAssistantOpen(false)} />}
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
