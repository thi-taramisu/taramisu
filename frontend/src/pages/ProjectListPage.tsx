import { useActionToast } from '@/components/toast/useActionToast'
import { ProjectListSkeleton } from '@/features/projects/ProjectListSkeleton'
import { useRef, useState } from 'react'
import { Link } from 'react-router-dom'
import { Archive, ArchiveRestore, Ellipsis, Star, Trash2 } from 'lucide-react'
import { Card, CardDescription, CardHeader, CardTitle } from '@/components/ui/card'
import { Button } from '@/components/ui/button'
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuTrigger,
} from '@/components/ui/dropdown-menu'
import { AppHeader } from '@/components/layout/AppHeader'
import { AppSidebar } from '@/components/layout/AppSidebar'
import { ProjectImage } from '@/features/projects/ProjectImage'
import { ProjectCard } from '@/features/projects/ProjectCard'
import { ImportProjectDialog } from '@/features/projects/ImportProjectDialog'
import { CreateProjectDialog } from '@/features/projects/CreateProjectDialog'
import { ArchiveProjectDialog } from '@/features/projects/ArchiveProjectDialog'
import { DeleteProjectDialog } from '@/features/projects/DeleteProjectDialog'
import { isExampleProject } from '@/api/mocks/data/headlamp'
import { AssistantPanel } from '@/features/assistant/AssistantPanel'
import { AssistantToggle } from '@/features/assistant/AssistantToggle'
import { useAssistantOpen } from '@/features/assistant/useAssistantOpen'
import { useAssistantEnabled } from '@/api/queries/assistant'
import { isUnauthorized } from '@/api/errors'
import { isVersionConflict } from '@/api/versions'
import type { Project } from '@/api/models/project'
import { useTranslation } from 'react-i18next'
import {
  useArchiveProject,
  useCreateProject,
  useDeleteProject,
  useProjects,
  useRestoreProject,
  useSetFavorite,
} from '@/api/queries/projects'

type MainView = 'projects' | 'archive'

/** Start page: project overview, favorites, and archived projects. */
export function ProjectListPage() {
  const { t } = useTranslation()
  const notify = useActionToast()
  const [sidebarCollapsed, setSidebarCollapsed] = useState(() => window.matchMedia?.('(max-width: 639px)').matches ?? false)
  const [activeView, setActiveView] = useState<MainView>('projects')
  const [createDialogOpen, setCreateDialogOpen] = useState(false)
  const [createDialogOpener, setCreateDialogOpener] =
    useState<HTMLButtonElement | null>(null)
  const projectsQuery = useProjects()
  const createProject = useCreateProject()
  const setFavorite = useSetFavorite()
  const archiveProject = useArchiveProject()
  const restoreProject = useRestoreProject()
  const deleteProject = useDeleteProject()
  const actionsButtons = useRef(new Map<string, HTMLButtonElement>())
  const [deleteDialogOpener, setDeleteDialogOpener] =
    useState<HTMLButtonElement | null>(null)
  const [projectToDelete, setProjectToDelete] = useState<Project | null>(null)
  const [archiveDialogOpener, setArchiveDialogOpener] =
    useState<HTMLButtonElement | null>(null)
  const [projectToArchive, setProjectToArchive] = useState<Project | null>(null)
  const [assistantOpen, setAssistantOpen] = useAssistantOpen()
  const assistantEnabled = useAssistantEnabled()

  async function handleCreateProject(name: string, image?: File) {
    const project = await createProject.mutateAsync({ name, description: t('ui:newProjectDescription'), image })
    notify({ tone: 'success', title: t('feedback.projectCreated', { name: project.name }) })
    setActiveView('projects')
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
    if (!projectToDelete || deleteProject.isPending) return
    const name = projectToDelete.name
    deleteProject.mutate(projectToDelete, {
      onSuccess: () => notify({ tone: 'success', title: t('feedback.projectDeleted', { name }) }),
      onError: (error) => notify({ tone: 'error', title: t(isVersionConflict(error) ? 'ui:recordVersionConflict' : 'feedback.projectDeleteFailed', { name }) }),
      onSettled: () => setProjectToDelete(null),
    })
  }

  const projects = projectsQuery.data ?? []
  const activeProjects = projects.filter((project) => !project.archived)
  const archivedProjects = projects.filter((project) => project.archived)

  return (
    // Fixed height like the workspace: the list scrolls in `main`, so the assistant panel keeps its input in view.
    <div className="flex h-screen flex-col">
      <AppHeader
        collapsed={sidebarCollapsed}
        onToggleSidebar={() => setSidebarCollapsed((previous) => !previous)}
      >
        {assistantEnabled && (
          <AssistantToggle open={assistantOpen} onToggle={() => setAssistantOpen(!assistantOpen)} />
        )}
      </AppHeader>

      <div className="flex min-h-0 flex-1">
        <AppSidebar
          collapsed={sidebarCollapsed}
          activeView={activeView}
          onShowProjects={() => setActiveView('projects')}
          onShowArchive={() => setActiveView('archive')}
          onCreateProject={(opener) => {
          setCreateDialogOpener(opener)
          setCreateDialogOpen(true)
        }}
        />

        <main className="min-w-0 flex-1 overflow-y-auto p-6">
          <div className="mx-auto max-w-4xl space-y-8">
            {projectsQuery.isError && (
              <div className="flex items-center justify-between gap-2">
                <p role="alert" className="text-sm text-destructive">{t('ui:theProjectsCouldNotBeLoaded')}</p>
                <Button variant="outline" size="sm" onClick={() => void projectsQuery.refetch()}>{t('ui:retry')}</Button>
              </div>
            )}
            {activeView === 'projects' ? (
              <>
                <div className="flex flex-wrap items-center justify-between gap-3">
                  <h1 className="text-2xl font-semibold">{t('navigation.projects')}</h1>
                  {!isUnauthorized(projectsQuery.error) && <ImportProjectDialog />}
                </div>
                {projectsQuery.isPending && <ProjectListSkeleton />}
                <section className="space-y-4">
                  <h2 className="text-xl font-semibold">{t('navigation.favorites')}</h2>

                  <div className="flex flex-wrap gap-4">
                    {activeProjects
                      .filter((project) => project.favorite)
                      .map((project) => (
                        <ProjectCard
                          key={project.id}
                          projectId={project.id}
                          name={project.name}
                          description={project.description}
                          image={project.image}
                          favorite={project.favorite}
                          favoritePending={setFavorite.isPending}
                          onToggleFavorite={() =>
                            handleToggleFavorite(project)
                          }
                        />
                      ))}
                  </div>
                </section>

                <section className="space-y-4">
                  <h2 className="text-xl font-semibold">{t('navigation.allProjects')}</h2>

                  <div className="space-y-3">
                    {activeProjects.map((project) => {
                      const projectDetails = (
                        <div className="min-w-0 flex-1">
                          <CardTitle>{project.name}</CardTitle>
                          <CardDescription>
                            {project.description} &middot; {project.owner}
                          </CardDescription>
                        </div>
                      )

                      return (
                        <Card key={project.id} className="py-3">
                          <CardHeader className="flex flex-row items-center gap-4">
                            <ProjectImage projectId={project.id} image={project.image} className="size-14 rounded-md" />
                            <Link
                              to={`/projects/${project.id}`}
                              aria-label={isExampleProject(project.id) ? t('ui:exampleProjectName', { name: project.name }) : project.name}
                              className="min-w-0 flex-1 hover:opacity-80"
                            >
                              {projectDetails}
                            </Link>

                            <Button
                              type="button"
                              variant="ghost"
                              size="icon"
                              className={`shrink-0 ${setFavorite.isPending ? 'opacity-50' : ''}`}
                              // aria-disabled instead of disabled keeps the focus on the star while it is saved.
                              aria-disabled={setFavorite.isPending}
                              onClick={() => handleToggleFavorite(project)}
                              aria-label={
                                project.favorite
                                  ? t('ui:removeFavorite', { name: project.name })
                                  : t('ui:addFavorite', { name: project.name })
                              }
                              aria-pressed={project.favorite}
                            >
                              <Star
                                className="size-5"
                                fill={project.favorite ? 'currentColor' : 'none'}
                              />
                            </Button>

                            <DropdownMenu>
                              <DropdownMenuTrigger asChild>
                                <Button
                                  type="button"
                                  variant="ghost"
                                  size="icon"
                                  className="shrink-0"
                                  ref={(button) => {
                                    if (button) {
                                      actionsButtons.current.set(project.id, button)
                                    } else {
                                      actionsButtons.current.delete(project.id)
                                    }
                                  }}
                                  aria-label={t('ui:projectActions', { name: project.name })}
                                >
                                  <Ellipsis className="size-5" />
                                </Button>
                              </DropdownMenuTrigger>

                              <DropdownMenuContent align="end" className="w-max">
                                <DropdownMenuItem
                                  onSelect={() => {
                                    setArchiveDialogOpener(actionsButtons.current.get(project.id) ?? null)
                                    setProjectToArchive(project)
                                  }}
                                >
                                  <Archive className="size-4" />
                                  {t('ui:archiveProject')}
                                </DropdownMenuItem>

                                <DropdownMenuItem
                                  variant="destructive"
                                  onSelect={() => {
                                    setDeleteDialogOpener(actionsButtons.current.get(project.id) ?? null)
                                    setProjectToDelete(project)
                                  }}
                                >
                                  <Trash2 className="size-4" />
                                  {t('ui:deleteProject')}
                                </DropdownMenuItem>
                              </DropdownMenuContent>
                            </DropdownMenu>
                          </CardHeader>
                        </Card>
                      )
                    })}
                  </div>
                </section>
              </>
            ) : (
              <section className="space-y-4">
                <h1 className="text-xl font-semibold">{t('navigation.archive')}</h1>

                {projectsQuery.isPending ? <ProjectListSkeleton /> : projectsQuery.isSuccess && archivedProjects.length === 0 ? (
                  <p className="text-sm text-muted-foreground">
                    {t('ui:noArchivedProjects')}
                  </p>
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
                              if (restoreProject.isPending) return
                              const name = project.name
                              restoreProject.mutate(project.id, {
                                onSuccess: () => notify({ tone: 'success', title: t('feedback.projectRestored', { name }) }),
                                onError: () => notify({ tone: 'error', title: t('feedback.projectRestoreFailed', { name }) }),
                              })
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
          if (!projectToArchive || archiveProject.isPending) return
          const name = projectToArchive.name
          archiveProject.mutate(projectToArchive.id, {
            onSuccess: () => notify({ tone: 'success', title: t('feedback.projectArchived', { name }) }),
            onError: () => notify({ tone: 'error', title: t('feedback.projectArchiveFailed', { name }) }),
          })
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
