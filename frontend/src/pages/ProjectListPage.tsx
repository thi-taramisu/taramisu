import { ProjectFilterChip } from '@/features/projects/ProjectFilterChip'
import { PROJECT_ROLES } from '@/features/project-settings/roles'
import { ProjectListHeader } from '@/features/projects/ProjectListHeader'
import { useEffect, useState } from 'react'
import { Archive, ArchiveRestore, FolderOpen, Info, List, LayoutGrid, Search, Star } from 'lucide-react'
import { Card, CardDescription, CardHeader, CardTitle } from '@/components/ui/card'
import { Button } from '@/components/ui/button'
import { AppHeader } from '@/components/layout/AppHeader'
import { AppSidebar } from '@/components/layout/AppSidebar'
import { SIDEBAR_ITEM, useSidebar } from '@/components/layout/useSidebar'
import { ProjectImage } from '@/features/projects/ProjectImage'
import { Link } from 'react-router-dom'
import { CreateProjectDialog } from '@/features/projects/CreateProjectDialog'
import { ArchiveProjectDialog } from '@/features/projects/ArchiveProjectDialog'
import { DeleteProjectDialog } from '@/features/projects/DeleteProjectDialog'
import { ProjectRiskLegend } from '@/features/projects/ProjectRiskBar'
import { CreateItemDialog } from '@/features/items/CreateItemDialog'
import { Popover, PopoverTrigger, PopoverContent } from '@/components/ui/popover'
import { ProjectCoverageLegend } from '@/features/projects/ProjectMetrics'
import { ProjectRow } from '@/features/projects/ProjectRow'
import { AssistantPanel } from '@/features/assistant/AssistantPanel'
import { AssistantToggle } from '@/features/assistant/AssistantToggle'
import { useAssistantOpen } from '@/features/assistant/useAssistantOpen'
import { useAssistantEnabled } from '@/api/queries/assistant'
import { isUnauthorized } from '@/api/errors'
import { isVersionConflict } from '@/api/versions'
import { SignInPrompt } from '@/auth/SignInPrompt'
import type { Project } from '@/api/models/project'
import { useTranslation } from 'react-i18next'
import {
  useArchiveProject,
  useCreateProject,
  useDeleteProject,
  useProjects,
  useRestoreProject,
  useSetFavorite,
  resetFailed,
} from '@/api/queries/projects'

type MainView = 'projects' | 'archive'

/** Start page: project overview, favorites, and archived projects. */
export function ProjectListPage() {
  const [now, setNow] = useState(() => new Date())
  useEffect(() => {
    const timer = window.setInterval(() => setNow(new Date()), 60_000)
    return () => window.clearInterval(timer)
  }, [])

  const { t, i18n } = useTranslation()
  const sidebar = useSidebar()
  const [activeView, setActiveView] = useState<MainView>('projects')
  const [createDialogOpen, setCreateDialogOpen] = useState(false)
  const [createDialogOpener, setCreateDialogOpener] = useState<HTMLButtonElement | null>(null)
  const [tab, setTab] = useState<'all' | 'favorites' | 'shared'>('all')
  const [filter, setFilter] = useState('')
  const [role, setRole] = useState('')
  const [sort, setSort] = useState('date')
  const [grid, setGrid] = useState(false)
  const [showAllEmpty, setShowAllEmpty] = useState(false)
  const [firstItem, setFirstItem] = useState<{ project: Project; opener: HTMLButtonElement } | null>(null)
  const projectsQuery = useProjects()
  const createProject = useCreateProject()
  const setFavorite = useSetFavorite()
  const archiveProject = useArchiveProject()
  const restoreProject = useRestoreProject()
  const deleteProject = useDeleteProject()
  const [deleteDialogOpener, setDeleteDialogOpener] = useState<HTMLButtonElement | null>(null)
  const [projectToDelete, setProjectToDelete] = useState<Project | null>(null)
  const [archiveDialogOpener, setArchiveDialogOpener] = useState<HTMLButtonElement | null>(null)
  const [projectToArchive, setProjectToArchive] = useState<Project | null>(null)
  const [assistantOpen, setAssistantOpen] = useAssistantOpen()
  const assistantEnabled = useAssistantEnabled()

  const mutations = [createProject, setFavorite, archiveProject, restoreProject, deleteProject]

  function handleCreateProject(name: string, image?: File) {
    resetFailed(...mutations)
    createProject.mutate(
      { name, description: t('ui:newProjectDescription'), image },
      {
        onSuccess: () => {
          setActiveView('projects')
          setTab('all')
          setRole('')
          setFilter('')
        },
      },
    )
  }

  function handleToggleFavorite(project: Project) {
    // While a favorite is saved, a second request could overtake it and the backend would keep the older state.
    if (project.archived || setFavorite.isPending) return
    resetFailed(...mutations)
    setFavorite.mutate({ projectId: project.id, favorite: !project.favorite })
  }

  function handleDeleteProject() {
    // A second confirm while the request runs would delete twice and report the second 404.
    if (!projectToDelete || deleteProject.isPending) return
    resetFailed(...mutations)
    deleteProject.mutate(projectToDelete, { onSettled: () => setProjectToDelete(null) })
  }

  const projects = projectsQuery.data ?? []
  const activeProjects = projects.filter((project) => !project.archived)
  const archivedProjects = projects.filter((project) => project.archived)
  const favorites = activeProjects.filter((project) => project.favorite)
  const shared = activeProjects.filter((project) => project.role !== 'OWNER')
  const tabs = { all: activeProjects, favorites, shared }
  const visible = tabs[tab]
    .filter(
      (project) =>
        (!role || project.role === role) &&
        (project.name + ' ' + project.description).toLocaleLowerCase().includes(filter.trim().toLocaleLowerCase()),
    )
    .toSorted((a, b) =>
      sort === 'name' ? a.name.localeCompare(b.name, i18n.language) : b.updatedAt.localeCompare(a.updatedAt),
    )
  const failedMutation = mutations.find((mutation) => mutation.isError)
  const actionFailed = failedMutation !== undefined

  const started = visible.filter(project => project.summary?.items !== 0)
  const groups = grid ? [{ label: 'grid', projects: visible }] : [
    { label: 'started', projects: started },
    { label: 'empty', projects: visible.filter(project => project.summary?.items === 0) },
  ]

  function renderProject(project: Project) {
    return (
      <ProjectRow
        key={project.id}
        project={project}
        grid={grid}
        favoritePending={setFavorite.isPending}
        onFirstItem={(opener) => setFirstItem({ project, opener })}
        now={now}
        onFavorite={() => handleToggleFavorite(project)}
        onArchive={(opener) => {
          setArchiveDialogOpener(opener)
          setProjectToArchive(project)
        }}
        onDelete={(opener) => {
          setDeleteDialogOpener(opener)
          setProjectToDelete(project)
        }}
      />
    )
  }

  return (
    // Fixed height like the workspace: the list scrolls in `main`, so the assistant panel keeps its input in view.
    <div className="flex h-screen flex-col">
      <AppHeader
        collapsed={!sidebar.open}
        onToggleSidebar={sidebar.toggle}
        ask={assistantEnabled && <AssistantToggle open={assistantOpen} onToggle={() => setAssistantOpen(!assistantOpen)} />}
      />

      <div className="relative flex min-h-0 flex-1">
        <AppSidebar
          open={sidebar.open}
          label={t('navigation.mainNavigation')}
          footer={
            <Button
              type="button"
              variant={activeView === 'archive' ? 'secondary' : 'ghost'}
              className={SIDEBAR_ITEM}
              onClick={() => {
                setActiveView('archive')
                sidebar.close()
              }}
              aria-label={t('navigation.archive')}
              aria-pressed={activeView === 'archive'}
            >
              <Archive className="size-[18px] text-muted-foreground" />
              {t('navigation.archive')}
              <small className="ml-auto text-xs tabular-nums text-muted-foreground">{archivedProjects.length}</small>
            </Button>
          }
        >
          <Button
            type="button"
            variant={activeView === 'projects' ? 'secondary' : 'ghost'}
            className={SIDEBAR_ITEM}
            onClick={() => {
              setActiveView('projects')
              setTab('all')
              setRole('')
              setFilter('')
              sidebar.close()
            }}
            aria-label={t('navigation.projects')}
            aria-pressed={activeView === 'projects'}
          >
            <FolderOpen className="size-[18px]" />
            {t('navigation.allProjects')}
          </Button>
          <section className="mt-8">
            <h2 className="mb-3 px-2 text-xs font-semibold tracking-wider text-muted-foreground uppercase">
              {t('navigation.favorites')}
            </h2>
            {favorites.map((project) => (
              <div key={project.id} data-slot="card" className="group flex items-center gap-1">
                <Link
                  to={`/projects/${project.id}`}
                  className="flex min-w-0 flex-1 items-center gap-2 rounded-md p-2 text-left text-sm hover:bg-accent"
                >
                  <ProjectImage projectId={project.id} image={project.image} className="size-6 rounded-md" />
                  <span className="truncate">{project.name}</span>
                </Link>
                <Button
                  variant="ghost"
                  size="icon-sm"
                  className="opacity-0 group-hover:opacity-100 focus-visible:opacity-100"
                  aria-disabled={setFavorite.isPending}
                  aria-label={t('ui:removeFavorite', { name: project.name })}
                  onClick={() => handleToggleFavorite(project)}
                >
                  <Star className="size-3" />
                </Button>
              </div>
            ))}
          </section>
        </AppSidebar>

        <main className="min-w-0 flex-1 overflow-y-auto p-3 sm:p-6 2xl:p-8">
          <div className="space-y-4">
            {projectsQuery.isPending && (
              <p className="text-sm text-muted-foreground">{t('ui:loadingProjects')}</p>
            )}
            {isUnauthorized(projectsQuery.error) && (
              <SignInPrompt>{t('ui:signInToSeeYourProjects')}</SignInPrompt>
            )}
            {projectsQuery.isError && !isUnauthorized(projectsQuery.error) && (
              <div className="flex items-center justify-between gap-2">
                <p role="alert" className="text-sm text-destructive">
                  {t('ui:theProjectsCouldNotBeLoaded')}
                </p>
                <Button variant="outline" size="sm" onClick={() => void projectsQuery.refetch()}>
                  {t('ui:retry')}
                </Button>
              </div>
            )}
            {actionFailed && (
              <p role="alert" className="text-sm text-destructive">
                {t(isVersionConflict(failedMutation.error) ? 'ui:recordVersionConflict' : 'ui:theChangeCouldNotBeSavedPleaseTryAgain')}
              </p>
            )}
            {activeView === 'projects' ? (
              <section className="space-y-4">
                <ProjectListHeader
                  onCreate={(button) => {
                    setCreateDialogOpener(button)
                    setCreateDialogOpen(true)
                  }}
                  canImport={!isUnauthorized(projectsQuery.error)}
                />
                <div className="flex flex-wrap gap-4 border-b">
                  {(Object.keys(tabs) as (keyof typeof tabs)[]).map((key) => (
                    <button
                      key={key}
                      aria-pressed={tab === key}
                      className="border-b-2 border-transparent py-2 text-sm text-muted-foreground aria-pressed:border-foreground aria-pressed:text-foreground"
                      onClick={() => setTab(key)}
                    >
                      {t(key === 'favorites' ? 'navigation.favorites' : `workspace.${key}`)}{' '}
                      <small className="rounded-full bg-muted px-1.5">{tabs[key].length}</small>
                    </button>
                  ))}
                </div>
                <div className="flex flex-wrap items-center gap-2 text-sm">
                  <label className="flex w-[220px] max-w-full items-center gap-2 rounded-md border px-2">
                    <Search size={15} />
                    <input
                      aria-label={t('workspace.filter')}
                      placeholder={t('workspace.filter')}
                      className="h-8 w-full min-w-20 bg-transparent"
                      value={filter}
                      onChange={(e) => setFilter(e.target.value)}
                    />
                  </label>
                  <ProjectFilterChip label={t('workspace.role')} value={role} onChange={setRole}
                    options={[{ value: '', label: t('workspace.any') },
                      ...PROJECT_ROLES.map(option => ({ value: option.value, label: t(option.label) }))]} />
                  <ProjectFilterChip label={t('workspace.sort')} value={sort} onChange={setSort}
                    options={[{ value: 'date', label: t('workspace.lastUpdated') }, { value: 'name', label: t('workspace.name') }]} />
                  <div className="ml-auto flex rounded-lg border p-0.5">
                    <Button
                      size="icon-sm"
                      variant={grid ? 'ghost' : 'secondary'}
                      aria-label={t('workspace.list')}
                      aria-pressed={!grid}
                      onClick={() => setGrid(false)}
                    >
                      <List />
                    </Button>
                    <Button
                      size="icon-sm"
                      variant={grid ? 'secondary' : 'ghost'}
                      aria-label={t('workspace.grid')}
                      aria-pressed={grid}
                      onClick={() => setGrid(true)}
                    >
                      <LayoutGrid />
                    </Button>
                  </div>
                </div>
                {projectsQuery.isSuccess && visible.length === 0 && (
                  <p className="py-8 text-sm text-muted-foreground">{t('search.noProjects')}</p>
                )}
                {!grid && started.length > 0 && (
                  <div className="hidden items-center gap-2 px-2 text-xs font-medium text-muted-foreground lg:grid lg:project-table-columns">
                    <span className="col-start-2">{t('search.types.projects')}</span>
                    <Popover>
                      <PopoverTrigger aria-label={t('workspace.coverageStages')} className="flex w-fit items-center gap-1">{t('workspace.taraCoverage')}<Info size={13} /></PopoverTrigger>
                      <PopoverContent><ProjectCoverageLegend /></PopoverContent>
                    </Popover>
                    <span>{t('workspace.maxRisk')}</span>
                    <span>{t('workspace.role')}</span>
                    <span className="text-right">{t('workspace.updated')}</span>
                  </div>
                )}
                {groups.map(({ label, projects: rows }) => rows.length > 0 && (
                  <div key={label}>
                    {label === 'empty' && <h2 className="mb-2 mt-5 text-sm font-semibold">{t('workspace.notStarted')} · {rows.length}</h2>}
                    <div className={grid ? 'grid grid-cols-[repeat(auto-fill,minmax(min(100%,22rem),1fr))] gap-4' : 'divide-y border-y'}>
                      {(label === 'empty' && !showAllEmpty ? rows.slice(0, 3) : rows).map(renderProject)}
                    </div>
                    {label === 'empty' && rows.length > 3 && (
                      <Button variant="ghost" size="sm" aria-expanded={showAllEmpty} onClick={() => setShowAllEmpty(!showAllEmpty)}>
                        {showAllEmpty ? t('workspace.showFewer') : t('workspace.moreEmpty', { count: rows.length - 3 })}
                      </Button>
                    )}
                  </div>
                ))}
                {grid && visible.length > 0 && <ProjectRiskLegend />}
              </section>
            ) : (
              <section className="space-y-4">
                <h1 className="text-xl font-semibold">{t('navigation.archive')}</h1>

                {archivedProjects.length === 0 ? (
                  <p className="text-sm text-muted-foreground">{t('ui:noArchivedProjects')}</p>
                ) : (
                  <div className="space-y-3">
                    {archivedProjects.map((project) => (
                      <Card key={project.id} className="py-3">
                        <CardHeader className="flex flex-row items-center gap-4">
                          <ProjectImage projectId={project.id} image={project.image} className="size-14 rounded-md" />
                          <div className="min-w-0 flex-1">
                            <CardTitle>{project.name}</CardTitle>
                            <CardDescription>
                              {project.description} &middot; {project.owner}
                            </CardDescription>
                          </div>

                          <Button
                            type="button"
                            variant="outline"
                            onClick={() => {
                              resetFailed(...mutations)
                              restoreProject.mutate(project.id)
                            }}
                            aria-label={t('ui:restoreNamedProject', { name: project.name })}
                          >
                            <ArchiveRestore className="size-4" />
                            {t('ui:restoreProject')}
                          </Button>
                        </CardHeader>
                      </Card>
                    ))}
                  </div>
                )}
              </section>
            )}
          </div>
        </main>
        {assistantEnabled && <AssistantPanel open={assistantOpen} onClose={() => setAssistantOpen(false)} />}
      </div>

      {firstItem && <CreateItemDialog projectId={firstItem.project.id} projectName={firstItem.project.name}
        open returnFocusTo={firstItem.opener} onOpenChange={(open) => { if (!open) setFirstItem(null) }} />}

      <CreateProjectDialog
        open={createDialogOpen}
        onOpenChange={setCreateDialogOpen}
        onCreateProject={handleCreateProject}
        returnFocusTo={createDialogOpener}
      />

      <ArchiveProjectDialog
        projectName={projectToArchive?.name ?? null}
        onOpenChange={(open) => {
          if (!open) {
            setProjectToArchive(null)
          }
        }}
        onConfirm={() => {
          if (!projectToArchive) return
          resetFailed(...mutations)
          archiveProject.mutate(projectToArchive.id)
        }}
        returnFocusTo={archiveDialogOpener}
      />

      <DeleteProjectDialog
        projectName={projectToDelete?.name ?? null}
        onOpenChange={(open) => {
          if (!open) {
            setProjectToDelete(null)
          }
        }}
        onConfirm={handleDeleteProject}
        returnFocusTo={deleteDialogOpener}
      />
    </div>
  )
}
