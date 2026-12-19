import { useQuery, useQueryClient } from '@tanstack/react-query'
import { useApi } from '../ApiProvider'
import { useSessionMutation } from './session'
import type { NewProject, Project, ProjectUpdate } from '../models/project'

// The list has its own key: everything below a project uses the prefix ['projects', projectId] (see
// `items.ts`), and refreshing the list must not refetch every project's tree.
export const projectKeys = {
  list: ['project-list'] as const,
  project: (projectId: string) => ['projects', projectId, 'details'] as const,
  // Outside ['projects', projectId], so refreshing a project's elements does not download its image again. Every change of
  // the image raises the project's version, and the URL stays the same, so the version tells whether the image changed.
  image: (projectId: string, version?: number) => ['project-image', projectId, version] as const,
}

export function useProjects() {
  const api = useApi()
  return useQuery({ queryKey: projectKeys.list, queryFn: () => api.projects.list() })
}

export function useProject(projectId: string) {
  const api = useApi()
  // 404s are not retried, see the query client in `main.tsx`.
  return useQuery({ queryKey: projectKeys.project(projectId), queryFn: () => api.projects.get(projectId) })
}

/** The title image of a project as a data URL; disabled for a project without one. */
export function useProjectImage(project: Pick<Project, 'id' | 'version' | 'hasImage'>) {
  const api = useApi()
  return useQuery({
    queryKey: projectKeys.image(project.id, project.version),
    queryFn: () => api.projects.image(project.id),
    enabled: project.hasImage,
    staleTime: Infinity,
  })
}

/**
 * What the current user may do in a project. Archived projects are read-only for all members until they
 * are restored; nothing can be edited before the project is loaded. The backend enforces the same (#233),
 * so this only shapes the UI.
 */
export function useProjectAccess(projectId: string) {
  const { data: project } = useProject(projectId)
  return {
    archived: project?.archived ?? false,
    canEdit: project !== undefined && !project.archived && (project.role === 'OWNER' || project.role === 'EDITOR'),
  }
}

/** Keep edits visible immediately and refresh the list-only coverage data. */
function useStoreProject() {
  const queryClient = useQueryClient()
  return (project: Project) => {
    void queryClient.invalidateQueries({ queryKey: ['search'] })
    queryClient.setQueryData(projectKeys.project(project.id), project)
    queryClient.setQueryData<Project[]>(projectKeys.list, (projects) => {
      if (!projects) return projects
      return projects.some((p) => p.id === project.id)
        ? projects.map((p) => (p.id === project.id ? { ...project, summary: project.summary ?? p.summary } : p))
        : [...projects, project]
    })
    void queryClient.invalidateQueries({ queryKey: projectKeys.list })
  }
}

/** Clears the errors of failed mutations, so an old failure is not shown after a new action. */
export function resetFailed(...mutations: { isError: boolean; reset: () => void }[]) {
  for (const mutation of mutations) {
    if (mutation.isError) mutation.reset()
  }
}

export function useCreateProject() {
  const api = useApi()
  const store = useStoreProject()
  return useSessionMutation({ mutationFn: (body: NewProject) => api.projects.create(body), onSuccess: store })
}

/**
 * Loads a project after a write that went through. Retried like every query, so a failed read does not report the write as
 * failed and does not make the user repeat it. A read that started before the write is cancelled first: `fetchQuery` would
 * reuse it and return the version from before the write.
 */
function useRefreshProject() {
  const api = useApi()
  const queryClient = useQueryClient()
  return async (projectId: string) => {
    const queryKey = projectKeys.project(projectId)
    await queryClient.cancelQueries({ queryKey })
    return queryClient.fetchQuery({ queryKey, queryFn: () => api.projects.get(projectId) })
  }
}

/** The name and description were saved, but the image was not; `project` is the saved project. */
export class ProjectImageError extends Error {
  readonly project: Project

  constructor(project: Project, options: { cause: unknown }) {
    super('The project image could not be saved.', options)
    this.name = 'ProjectImageError'
    this.project = project
  }
}

/** A new title image, `null` to remove it, `undefined` to keep it. */
type ImageChange = File | null | undefined

/**
 * Renames a project, i.e. changes its name and description, and changes its title image. The image is changed after the
 * rename: it raises the version the rename is checked against. If only the image fails, the error is a `ProjectImageError`.
 */
export function useUpdateProject() {
  const api = useApi()
  const store = useStoreProject()
  const refresh = useRefreshProject()
  return useSessionMutation({
    mutationFn: async ({ projectId, version, image, ...body }: ProjectUpdate & { projectId: string; version?: number; image?: ImageChange }) => {
      const saved = await api.projects.update(projectId, body, version)
      if (image === undefined) return saved
      try {
        await (image ? api.projects.setImage(projectId, image) : api.projects.removeImage(projectId))
      } catch (cause) {
        throw new ProjectImageError(saved, { cause })
      }
      return refresh(projectId)
    },
    onSuccess: store,
    // The rename was saved, so the views show it and its version.
    onError: (error) => {
      if (error instanceof ProjectImageError) store(error.project)
    },
  })
}

/** Uploads the title image of a project, e.g. of one just created. */
export function useSetProjectImage() {
  const api = useApi()
  const store = useStoreProject()
  const refresh = useRefreshProject()
  return useSessionMutation({
    mutationFn: async ({ projectId, image }: { projectId: string; image: File }) => {
      await api.projects.setImage(projectId, image)
      return refresh(projectId)
    },
    onSuccess: store,
  })
}

/** Shows the new favorite state at once; undone on failure. */
export function useSetFavorite() {
  const api = useApi()
  const queryClient = useQueryClient()
  return useSessionMutation({
    mutationFn: ({ projectId, favorite }: { projectId: string; favorite: boolean }) =>
      api.projects.setFavorite(projectId, favorite),
    onMutate: async ({ projectId, favorite }) => {
      await queryClient.cancelQueries({ queryKey: projectKeys.list })
      const previous = queryClient.getQueryData<Project[]>(projectKeys.list)
      queryClient.setQueryData<Project[]>(projectKeys.list, (projects) =>
        projects?.map((p) => (p.id === projectId ? { ...p, favorite } : p)))
      return { previous }
    },
    onError: (_error, _variables, context) => {
      queryClient.setQueryData(projectKeys.list, context?.previous)
    },
    // The list already shows the new state; only the project's own query still needs it.
    onSuccess: (_, { projectId, favorite }) =>
      queryClient.setQueryData<Project>(projectKeys.project(projectId), (project) => project && { ...project, favorite }),
  })
}

export function useArchiveProject() {
  const api = useApi()
  const store = useStoreProject()
  return useSessionMutation({ mutationFn: (projectId: string) => api.projects.archive(projectId), onSuccess: store })
}

export function useRestoreProject() {
  const api = useApi()
  const store = useStoreProject()
  return useSessionMutation({ mutationFn: (projectId: string) => api.projects.restore(projectId), onSuccess: store })
}

export function useDeleteProject() {
  const api = useApi()
  const queryClient = useQueryClient()
  return useSessionMutation({
    mutationFn: ({ id, version }: Pick<Project, 'id' | 'version'>) => api.projects.delete(id, version),
    onSuccess: (_, { id: projectId }) => {
      queryClient.setQueryData<Project[]>(projectKeys.list, (projects) => projects?.filter((p) => p.id !== projectId))
      queryClient.removeQueries({ queryKey: projectKeys.project(projectId) })
      void queryClient.invalidateQueries({ queryKey: ['search'] })
      return queryClient.invalidateQueries({ queryKey: projectKeys.list })
    },
  })
}
