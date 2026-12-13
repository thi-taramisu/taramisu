import { FolderOpen, ListTree, Plus } from 'lucide-react'
import { useState } from 'react'
import { matchPath, Outlet, useLocation, useNavigate, useParams } from 'react-router-dom'
import { EntityPageSkeleton, ListSkeleton } from '@/components/loading/ContentSkeletons'
import { AppLayout } from '@/components/layout/AppHeader'
import { AppSidebar } from '@/components/layout/AppSidebar'
import { useSidebar } from '@/components/layout/useSidebar'
import { Button } from '@/components/ui/button'
import { NotFoundPage } from '../../pages/NotFoundPage'
import { isNotFound } from '../../api/errors'
import { canShowElements } from '../../api/projectFeatures'
import type { EntityType } from '../../api/models/tree'
import { useAssetsWithoutProperties, useProjectTree } from '../../api/queries/items'
import { useProject, useProjectAccess } from '../../api/queries/projects'
import { CreateItemDialog } from '../items/CreateItemDialog'
import { DeleteItemDialog } from '../items/DeleteItemDialog'
import { DeleteElementDialog } from './DeleteElementDialog'
import { entityPath, entityTitle, findNodePath } from './entities'
import { Filetree } from './Filetree'
import { FiletreeSkeleton } from './FiletreeSkeleton'
import { NewElementMenu } from './NewElementMenu'
import { ProjectHeader } from './ProjectHeader'
import { linkedParentIds, type TreeDrag } from './treeDragDrop'
import { useTreeLinkToast } from './useTreeLinkToast'
import { useTranslation } from 'react-i18next'

export function WorkspaceLayout() {
  const { t } = useTranslation()
  const { projectId = '' } = useParams()
  const project = useProject(projectId)
  const tree = useProjectTree(projectId, { enabled: Boolean(project.data) })
  const { canEdit } = useProjectAccess(projectId)
  const linkFromTree = useTreeLinkToast(projectId)
  // Loaded up front, so the drag can rule them out as targets; until they are loaded the link request checks it.
  // Only where the project shows assets, as elsewhere the loaded list would add a count to the Assets tab.
  const withoutProperties = useAssetsWithoutProperties(projectId, tree.data?.map((item) => item.id) ?? [], { enabled: canEdit && canShowElements(projectId, 'assets') })
  const [firstItemButton, setFirstItemButton] = useState<HTMLButtonElement | null>(null)
  const [deleting, setDeleting] = useState<TreeDrag>()
  const { pathname, search } = useLocation()
  const graph = new URLSearchParams(search).get('view') === 'graph'
  const sidebar = useSidebar()
  const navigate = useNavigate()

  /**
   * Leaves the page only if it shows what was deleted: an item is deleted with everything in it, while the elements
   * below any other element remain.
   */
  function leaveDeleted({ node, item }: TreeDrag) {
    const page = matchPath('/projects/:projectId/:type/:entityId/*', pathname)?.params
    if (!page) return
    if (node.type === 'items') {
      if (findNodePath(page.type as EntityType, page.entityId ?? '', [node])) navigate(`/projects/${projectId}`)
    } else if (page.type === node.type && page.entityId === node.id) navigate(entityPath(projectId, 'items', item.id))
  }

  // A deleted or unknown project has no workspace.
  if (isNotFound(project.error)) return <NotFoundPage />

  const atRoot = matchPath('/projects/:projectId', pathname)
  const loadError = project.isError && (
    <div className="flex items-center gap-2 border-b px-4 py-2">
      <p role="alert" className="text-sm text-destructive">{t('ui:theProjectCouldNotBeLoadedSoItCannotBeEdited')}</p>
      <Button variant="outline" size="sm" onClick={() => void project.refetch()}>{t('ui:retry')}</Button>
    </div>
  )

  function workspaceState() {
    if (tree.isPending) return (
      <div className="w-full max-w-sm text-left"><ListSkeleton label={t('ui:loading')} /></div>
    )
    if (!tree.data) return (
      <>
        <p role="alert">{t('ui:loadElementsError')}</p>
        <Button variant="outline" onClick={() => void tree.refetch()}>{t('ui:retry')}</Button>
      </>
    )

    const empty = tree.data.length === 0
    const Icon = empty ? FolderOpen : ListTree
    return (
      <>
        <Icon aria-hidden className="size-7" />
        <p>{t(empty ? 'workspace.emptyProject' : 'ui:selectTreeElement')}</p>
        {empty && canEdit && (
          <Button onClick={event => setFirstItemButton(event.currentTarget)}><Plus />{t('workspace.firstItem')}</Button>
        )}
        {!empty && !sidebar.open && (
          <Button variant="outline" onClick={sidebar.toggle}>{t('navigation.projectElements')}</Button>
        )}
      </>
    )
  }

  return (
    <>
      <AppLayout
        sidebar={sidebar}
        projectId={projectId}
        projectContext={<ProjectHeader project={project.data} />}
        notice={loadError}
      >
        <AppSidebar open={sidebar.open} projectId={projectId} label={t('navigation.projectElements')} resizeLabel={t('navigation.resizeProjectElements')}>
          <div className="mb-3 flex items-center justify-between gap-2 px-1.5">
            <h2 className="text-xs font-semibold tracking-wider text-muted-foreground uppercase">{t('navigation.projectElements')}</h2>
            <NewElementMenu projectId={projectId} projectName={project.data?.name ?? t('search.types.projects')} disabled={!canEdit} />
          </div>
          {project.data && tree.data ? (
            <Filetree
              nodes={tree.data}
              projectId={projectId}
              projectName={project.data.name}
              onLink={canEdit ? linkFromTree : undefined}
              onDelete={canEdit ? setDeleting : undefined}
              canLinkTo={(target) => target.type !== 'assets' || !withoutProperties.has(target.id)}
            />
          ) : !project.isError && !(tree.isError && atRoot) && (
            tree.isError
              ? <p role="alert" className="px-2 py-3 text-sm text-destructive">{t('ui:loadElementsError')}</p>
              : <FiletreeSkeleton />
          )}
        </AppSidebar>
        {/* relative keeps absolutely positioned content such as sr-only text inside the scroll area; it would extend the page otherwise. */}
        <main className="relative min-w-0 flex-1 overflow-y-auto p-6">
          {project.isPending ? (
            <EntityPageSkeleton label={t('ui:loadingProject')} graph={graph} />
          ) : project.data && !atRoot ? <Outlet /> : !loadError && (
            <div className="flex h-full flex-col items-center justify-center gap-3 text-center text-sm text-muted-foreground">
              {workspaceState()}
            </div>
          )}
        </main>
      </AppLayout>
      {firstItemButton && project.data && (
        <CreateItemDialog projectId={projectId} projectName={project.data.name} open
          returnFocusTo={firstItemButton} onOpenChange={open => { if (!open) setFirstItemButton(null) }} />
      )}
      {deleting && (deleting.node.type === 'items' ? (
        <DeleteItemDialog
          projectId={projectId}
          item={deleting.node}
          open
          onOpenChange={(open) => { if (!open) setDeleting(undefined) }}
          onDeleted={() => leaveDeleted(deleting)}
        />
      ) : (
        <DeleteElementDialog
          projectId={projectId}
          element={{ type: deleting.node.type, id: deleting.node.id, itemId: deleting.item.id }}
          name={entityTitle(deleting.node)}
          parentCount={linkedParentIds(deleting.item, deleting.node).size}
          onClose={() => setDeleting(undefined)}
          onDeleted={() => leaveDeleted(deleting)}
        />
      ))}
    </>
  )
}
