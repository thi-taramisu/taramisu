import type { ApiClient } from './client'
import type { Project } from './models/project'
import type { components } from './schema'
import type { ProjectService } from './services/projects'
import { unwrap } from './unwrap'
import { ifMatch, type Versioned } from './versions'

type ProjectBody = components['schemas']['TaraProjectBody'] & Versioned

function toProject(body: ProjectBody): Project {
  return {
    id: body.id,
    version: body.version,
    name: body.name,
    description: body.description ?? '',
    role: body.role,
    summary: body.summary,
    updatedAt: body.updated_at ?? body.created_at,
    archived: body.archived_at != null,
    favorite: body.is_favorite,
  }
}

/** Project records come from the backend. */
export function createProjectApi(client: ApiClient): ProjectService {

  const fetchProject = (projectId: string) =>
    unwrap(client.GET('/api/v1/projects/{id}', { params: { path: { id: projectId } } }))

  return {
    list: async () => {
      const bodies = await unwrap(client.GET('/api/v1/projects'))
      return (bodies ?? []).map(toProject)
    },
    get: async (projectId) => {
      return toProject(await fetchProject(projectId))
    },
    create: async ({ name, description }) => {
      const body = await unwrap(client.POST('/api/v1/projects', { body: { name: name.trim(), description } }))
      return toProject(body)
    },
    update: async (projectId, { name, description }, version) => {
      const body = await unwrap(
        client.PATCH('/api/v1/projects/{id}', {
          params: { path: { id: projectId } },
          headers: ifMatch(version),
          body: { name: name.trim(), description },
        }),
      )
      return toProject(body)
    },
    setFavorite: async (projectId, favorite) => {
      const params = { params: { path: { id: projectId } } }
      await unwrap(favorite
        ? client.PUT('/api/v1/projects/{id}/favorite', params)
        : client.DELETE('/api/v1/projects/{id}/favorite', params))
    },
    archive: async (projectId) => {
      return toProject(await unwrap(client.POST('/api/v1/projects/{id}/archive', { params: { path: { id: projectId } } })))
    },
    restore: async (projectId) => {
      return toProject(await unwrap(client.POST('/api/v1/projects/{id}/unarchive', { params: { path: { id: projectId } } })))
    },
    delete: async (projectId, version) => {
      await unwrap(client.DELETE('/api/v1/projects/{id}', {
        params: { path: { id: projectId } },
        headers: ifMatch(version),
      }))
    },
  }
}
