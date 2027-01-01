import { Archive, FolderOpen, Info, List, LayoutGrid, Plus, Search, Star, Users, CircleDashed } from 'lucide-react'
import { useEffect, useState } from 'react'
import { useTranslation } from 'react-i18next'
import { Link, useNavigate } from 'react-router-dom'
import { isUnauthorized } from '@/api/errors'
import type { Project } from '@/api/models/project'
import {
  useArchiveProject,
  useCreateProject,
  useSetProjectImage,
  useDeleteProject,
  useProjects,
  useRestoreProject,
  useSetFavorite,
} from '@/api/queries/projects'
import { isVersionConflict } from '@/api/versions'
import { AppLayout } from '@/components/layout/AppHeader'
import { AppSidebar } from '@/components/layout/AppSidebar'
import { SIDEBAR_ITEM, useSidebar } from '@/components/layout/useSidebar'
import { useActionToast } from '@/components/toast/useActionToast'
import { Button } from '@/components/ui/button'
import { Popover, PopoverTrigger, PopoverContent } from '@/components/ui/popover'
import { CreateItemDialog } from '@/features/items/CreateItemDialog'
import { PROJECT_ROLES } from '@/features/project-settings/roles'
import { ArchiveProjectDialog } from '@/features/projects/ArchiveProjectDialog'
import { CreateProjectDialog } from '@/features/projects/CreateProjectDialog'
import { DeleteProjectDialog } from '@/features/projects/DeleteProjectDialog'
import { ProjectFilterChip } from '@/features/projects/ProjectFilterChip'
import { ProjectImage } from '@/features/projects/ProjectImage'
import { ProjectListSkeleton } from '@/features/projects/ProjectListSkeleton'
import { ImportProjectDialog } from '@/features/projects/ImportProjectDialog'
import { ProjectCoverageLegend } from '@/features/projects/ProjectMetrics'
import { ArchivedProjectRow, FavoriteButton, ProjectCard, type ProjectAction } from '@/features/projects/ProjectCard'
import { SortHeading } from '@/features/projects/SortHeading'
import { sortBy, sortProjects, type SortKey } from '@/features/projects/sortProjects'
import { ViewOptions } from '@/features/workspace/ViewSwitch'
import { ENTITY_ICONS } from '@/lib/entityIcons'

const views = [
  { key: 'projects', empty: 'workspace.noProjects', label: 'navigation.allProjects', icon: ENTITY_ICONS.projects },
  { key: 'shared', empty: 'workspace.noShared', label: 'workspace.shared', icon: Users },
  { key: 'empty', empty: 'workspace.noUnstarted', label: 'workspace.notStarted', icon: CircleDashed },
  { key: 'archive', empty: 'ui:noArchivedProjects', label: 'navigation.archive', icon: Archive },
] as const

type MainView = typeof views[number]['key'] | 'favorites'

type Dialog = { action: 'create' } | { action: ProjectAction; project: Project }

const VIEW_STORAGE_KEY = 'taramisu.projects.view'

function readGrid() {
  try {
    return localStorage.getItem(VIEW_STORAGE_KEY) === 'grid'
  } catch {
    return false
  }
}

/** Start page: project overview, favorites, and archived projects. */
export function ProjectListPage() {
  const [now, setNow] = useState(() => new Date())
  useEffect(() => {
    const timer = window.setInterval(() => setNow(new Date()), 60_000)
    return () => window.clearInterval(timer)
  }, [])

  const { t, i18n } = useTranslation()
  const navigate = useNavigate()
  const notify = useActionToast()
  const sidebar = useSidebar()
  const [activeView, setActiveView] = useState<MainView>('projects')
  const [dialog, setDialog] = useState<Dialog | null>(null)
  // Keep the trigger through the close animation so focus can return to it.
  const [opener, setOpener] = useState<HTMLButtonElement | null>(null)
  const [filter, setFilter] = useState('')
  const [role, setRole] = useState('')
  const [sort, setSort] = useState(() => sortBy('risk'))
  const [grid, setGrid] = useState(readGrid)
  const projectsQuery = useProjects()
  const createProject = useCreateProject()
  const setProjectImage = useSetProjectImage()
  const setFavorite = useSetFavorite()
  const archiveProject = useArchiveProject()
  const restoreProject = useRestoreProject()
  const deleteProject = useDeleteProject()

  function openDialog(next: Dialog, trigger: HTMLButtonElement | null) {
    setOpener(trigger)
    setDialog(next)
  }

  const dialogProps = {
    returnFocusTo: opener,
    onOpenChange(open: boolean) {
      if (!open) setDialog(null)
    },
  }

  async function handleCreateProject(name: string, image?: File) {
    const project = await createProject.mutateAsync({ name, description: t('ui:newProjectDescription') })
    notify({
      tone: 'success',
      title: t('feedback.projectCreated', { name: project.name }),
      actions: [{ label: t('workspace.openProject'), icon: FolderOpen, onClick: () => navigate(`/projects/${project.id}`) }],
    })
    // The project exists without its image, so a failed upload does not fail the dialog.
    if (image) {
      setProjectImage.mutate({ projectId: project.id, image }, {
        onError: () => notify({ tone: 'error', title: t('feedback.projectImageUploadFailed', { name: project.name }) }),
      })
    }
    selectView('projects')
  }

  function showGrid(next: boolean) {
    setGrid(next)
    try {
      localStorage.setItem(VIEW_STORAGE_KEY, next ? 'grid' : 'list')
    } catch {
      // Without storage the choice lasts until the page is left.
    }
  }

  function handleToggleFavorite(project: Project) {
    // While a favorite is saved, a second request could overtake it and the backend would keep the older state.
    if (project.archived || setFavorite.isPending) return
    const name = project.name
    setFavorite.mutate({ projectId: project.id, favorite: !project.favorite }, {
      onSuccess: () => notify({ tone: 'success', title: t(project.favorite ? 'feedback.favoriteRemoved' : 'feedback.favoriteAdded', { name }) }),
      onError: () => notify({ tone: 'error', title: t('feedback.favoriteFailed', { name }) }),
    })
  }

  function handleDeleteProject() {
    // A second confirm while the request runs would delete twice and report the second 404.
    if (dialog?.action !== 'delete' || deleteProject.isPending) return
    const name = dialog.project.name
    deleteProject.mutate(dialog.project, {
      onSuccess: () => notify({ tone: 'success', title: t('feedback.projectDeleted', { name }) }),
      onError: (error) => notify({ tone: 'error', title: t(isVersionConflict(error) ? 'ui:recordVersionConflict' : 'feedback.projectDeleteFailed', { name }) }),
      onSettled: () => setDialog(current => current === dialog ? null : current),
    })
  }

  function handleRestoreProject(project: Project) {
    if (restoreProject.isPending) return
    const name = project.name
    restoreProject.mutate(project.id, {
      onSuccess: () => notify({ tone: 'success', title: t('feedback.projectRestored', { name }) }),
      onError: () => notify({ tone: 'error', title: t('feedback.projectRestoreFailed', { name }) }),
    })
  }

  const projects = projectsQuery.data ?? []
  const activeProjects = projects.filter((project) => !project.archived)
  const collections = {
    projects: activeProjects,
    favorites: activeProjects.filter(project => project.favorite),
    archive: projects.filter(project => project.archived),
    shared: activeProjects.filter(project => project.role !== 'OWNER'),
    empty: activeProjects.filter(project => project.summary?.items === 0),
  }
  const view = views.find(entry => entry.key === activeView) ?? {
    label: 'navigation.favorites', empty: 'workspace.noFavorites', icon: Star,
  }
  const query = filter.trim().toLocaleLowerCase(i18n.language)
  const visible = activeView === 'archive' ? collections.archive : sortProjects(
    collections[activeView].filter(project =>
      (!role || project.role === role) &&
      (!query || `${project.name} ${project.description}`.toLocaleLowerCase(i18n.language).includes(query)),
    ),
    sort,
    i18n.language,
  )

  function selectView(next: MainView) {
    setActiveView(next)
    setRole('')
    setFilter('')
    sidebar.close()
  }

  const filtered = Boolean(query || role)
  const EmptyIcon = filtered ? Search : view.icon
  const emptyState = projectsQuery.isSuccess && visible.length === 0 && (
    <div className="flex flex-col items-center gap-3 rounded-xl border border-dashed px-4 py-14 text-center text-sm">
      <EmptyIcon aria-hidden className="size-6 text-muted-foreground" />
      <output className="font-medium">{t(filtered ? 'search.noProjects' : view.empty)}</output>
      {filtered && <Button variant="outline" size="sm" onClick={() => selectView(activeView)}>{t('search.clearFilters')}</Button>}
      {!filtered && activeView === 'projects' && <p className="text-muted-foreground">{t('workspace.getStarted')}</p>}
    </div>
  )

  return (
    <>
      <AppLayout sidebar={sidebar}>
        <AppSidebar open={sidebar.open} label={t('navigation.mainNavigation')}>
          <div className="space-y-1">
            {views.map(({ key, label, icon: Icon }) => (
              <Button key={key} type="button" variant="ghost" className={SIDEBAR_ITEM}
                onClick={() => selectView(key)}
                aria-label={t(key === 'projects' ? 'navigation.projects' : label)}
                aria-pressed={activeView === key}>
                <Icon aria-hidden="true" className="size-4" />
                <span className="truncate">{t(label)}</span>
                {projectsQuery.data && <span className="ml-auto text-xs tabular-nums">{collections[key].length}</span>}
              </Button>
            ))}
          </div>
          <section className="mt-5 border-t pt-4">
            <h2 className="mb-1">
              <button type="button" onClick={() => selectView('favorites')} aria-pressed={activeView === 'favorites'}
                className="flex h-8 w-full items-center gap-2 rounded-md px-2.5 text-xs font-semibold tracking-wider text-muted-foreground uppercase hover:bg-accent aria-pressed:bg-sidebar-accent aria-pressed:text-sidebar-accent-foreground">
                <Star className="size-3.5" />
                {t('navigation.favorites')}
              </button>
            </h2>
            {projectsQuery.isSuccess && !collections.favorites.length && (
              <p className="px-2.5 py-1 text-xs text-muted-foreground">{t('workspace.favoriteHint')}</p>
            )}
            {collections.favorites.map((project) => (
              <div key={project.id} data-slot="card" className="group flex items-center gap-1">
                <Link
                  to={`/projects/${project.id}`}
                  className="flex min-w-0 flex-1 items-center gap-2 rounded-md p-2 text-left text-sm hover:bg-accent"
                >
                  <ProjectImage project={project} className="size-5 rounded-md" />
                  <span className="truncate">{project.name}</span>
                </Link>
                <FavoriteButton compact project={project} pending={setFavorite.isPending} onClick={() => handleToggleFavorite(project)} />
              </div>
            ))}
          </section>
        </AppSidebar>

        <main className="@container min-w-0 flex-1 overflow-y-auto bg-muted/25 p-4 sm:p-6">
          <div className="space-y-4">
            {projectsQuery.isError && (
              <div className="flex items-center justify-between gap-2">
                <p role="alert" className="text-sm text-destructive">{t('ui:theProjectsCouldNotBeLoaded')}</p>
                <Button variant="outline" size="sm" onClick={() => void projectsQuery.refetch()}>{t('ui:retry')}</Button>
              </div>
            )}
            {activeView !== 'archive' ? (
              <section className="space-y-4">
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <h1 className="text-xl font-semibold">{t(view.label)}</h1>
                  <div className="flex flex-wrap gap-2 @max-sm:w-full @max-sm:*:flex-auto @max-sm:*:px-2 @max-xs:[&_svg]:hidden">
                    {!isUnauthorized(projectsQuery.error) && <ImportProjectDialog />}
                    <Button onClick={event => openDialog({ action: 'create' }, event.currentTarget)}>
                      <Plus />{t('navigation.createProject')}
                    </Button>
                  </div>
                </div>
                <div className="flex flex-wrap items-center gap-2 text-sm">
                  <label className="flex h-9 min-w-0 flex-[1_1_10rem] @max-xl:order-first items-center gap-2 rounded-lg border bg-background px-3 text-muted-foreground focus-within:ring-2 focus-within:ring-ring/40 @2xl:max-w-80">
                    <Search className="size-4 shrink-0" />
                    <input
                      aria-label={t('workspace.filter')}
                      placeholder={t('workspace.filter')}
                      className="w-full min-w-0 bg-transparent text-foreground outline-none placeholder:text-muted-foreground"
                      value={filter}
                      onChange={(e) => setFilter(e.target.value)}
                    />
                  </label>
                  <div className="flex w-full flex-wrap gap-2 @xl:contents @max-xl:*:flex-auto @max-xs:*:px-1.5">
                    <ProjectFilterChip
                      label={t('workspace.role')}
                      value={role}
                      onChange={setRole}
                      options={[
                        { value: '', label: t('workspace.any') },
                        ...PROJECT_ROLES.map(option => ({ value: option.value, label: t(option.label) })),
                      ]}
                    />
                    <ProjectFilterChip<SortKey>
                      label={t('workspace.sort')}
                      value={sort.key}
                      onChange={key => setSort(sortBy(key))}
                      options={[
                        { value: 'date', label: t('workspace.lastUpdated') },
                        { value: 'name', label: t('workspace.name') },
                        { value: 'risk', label: t('workspace.maxRisk') },
                      ]}
                    />
                  </div>
                  <div className="ml-auto @max-xl:order-first">
                    <ViewOptions
                      options={[[false, t('workspace.list'), List], [true, t('workspace.grid'), LayoutGrid]]}
                      value={grid}
                      onChange={showGrid}
                    />
                  </div>
                </div>
                {projectsQuery.isPending && <ProjectListSkeleton layout={grid ? 'grid' : 'list'} />}
                {emptyState}
                {visible.length > 0 && (
                  <div className={grid
                    ? 'grid grid-cols-[repeat(auto-fill,minmax(min(100%,18.5rem),1fr))] gap-x-4'
                    : 'divide-y overflow-hidden rounded-xl border bg-card shadow-xs'}>
                    {!grid && (
                      <div className="hidden items-center gap-2 bg-muted/50 px-3 py-2.5 text-xs font-medium text-muted-foreground @2xl:grid @2xl:project-table-columns">
                        <SortHeading field="name" label={t('search.types.projects')} sort={sort} onSort={setSort} className="col-start-2" />
                        <Popover>
                          <PopoverTrigger aria-label={t('workspace.coverageStages')} className="flex w-fit items-center gap-1 text-left">
                            {t('workspace.taraCoverage')}<Info size={13} />
                          </PopoverTrigger>
                          <PopoverContent><ProjectCoverageLegend /></PopoverContent>
                        </Popover>
                        <SortHeading field="risk" label={t('workspace.maxRisk')} sort={sort} onSort={setSort} />
                        <span>{t('workspace.role')}</span>
                        <SortHeading field="date" label={t('workspace.updated')} sort={sort} onSort={setSort} className="justify-self-end" />
                      </div>
                    )}
                    <div className={grid ? 'contents' : 'striped-rows divide-y'}>
                      {visible.map(project => (
                        <ProjectCard
                          key={project.id}
                          project={project}
                          grid={grid}
                          justCreated={project.id === createProject.data?.id}
                          now={now}
                          favoritePending={setFavorite.isPending}
                          onFavorite={() => handleToggleFavorite(project)}
                          onAction={(action, trigger) => openDialog({ action, project }, trigger)}
                        />
                      ))}
                    </div>
                  </div>
                )}
              </section>
            ) : (
              <section className="space-y-4">
                <h1 className="text-xl font-semibold">{t('navigation.archive')}</h1>

                {projectsQuery.isPending && <ProjectListSkeleton layout="archive" />}
                {emptyState}
                {visible.length > 0 && (
                  <div className="space-y-3">
                    {visible.map((project) => (
                      <ArchivedProjectRow key={project.id} project={project} onRestore={() => handleRestoreProject(project)} />
                    ))}
                  </div>
                )}
              </section>
            )}
          </div>
        </main>
      </AppLayout>

      {dialog?.action === 'firstItem' && (
        <CreateItemDialog
          {...dialogProps}
          projectId={dialog.project.id}
          projectName={dialog.project.name}
          open
        />
      )}
      <CreateProjectDialog
        {...dialogProps}
        open={dialog?.action === 'create'}
        onCreateProject={handleCreateProject}
      />
      <ArchiveProjectDialog
        {...dialogProps}
        projectName={dialog?.action === 'archive' ? dialog.project.name : null}
        onConfirm={() => {
          if (dialog?.action !== 'archive' || archiveProject.isPending) return
          const { id, name } = dialog.project
          archiveProject.mutate(id, {
            onSuccess: () => notify({ tone: 'success', title: t('feedback.projectArchived', { name }) }),
            onError: () => notify({ tone: 'error', title: t('feedback.projectArchiveFailed', { name }) }),
          })
        }}
      />
      <DeleteProjectDialog
        {...dialogProps}
        projectName={dialog?.action === 'delete' ? dialog.project.name : null}
        onConfirm={handleDeleteProject}
      />
    </>
  )
}
