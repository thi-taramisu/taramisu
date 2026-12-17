import type { ApiClient } from './client'
import { isExampleProject } from './mocks/data/headlamp'
import { createExampleProjectApi } from './mocks/mockProjectApi'
import { createMockProjectExtras, type MockProjectExtras } from './mocks/mockProjectExtras'
import type { Project } from './models/project'
import type { components } from './schema'
import { readImage } from './readImage'
import type { ProjectService } from './services/projects'
import { unwrap } from './unwrap'
import { ifMatch, type Versioned } from './versions'

// REAL: the project service on `/api/v1/projects`, with the title image on `/api/v1/projects/{project_id}/title-image`.
// Fields the backend does not have yet come from the
// mocked extras (`./mocks/mockProjectExtras.ts`); the example project comes from the mock project API
// until it lives in the backend (#250).

type ProjectBody = components['schemas']['TaraProjectBody'] & Versioned

const titleImage = '/api/v1/projects/{project_id}/title-image'
const inProject = (projectId: string) => ({ params: { path: { project_id: projectId } } })

export interface ProjectApiOptions {
  extras?: MockProjectExtras
  /** Serves the example project; its changes stay in memory. */
  example?: ProjectService
}

export function createProjectApi(
  client: ApiClient,
  {
    extras = createMockProjectExtras(),
    example = createExampleProjectApi(),
  }: ProjectApiOptions = {},
): ProjectService {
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
      hasImage: body.title_image_url != null,
      ...extras.get(body.id),
    }
  }

  const fetchProject = (projectId: string) =>
    unwrap(client.GET('/api/v1/projects/{id}', { params: { path: { id: projectId } } }))

  return {
    list: async () => {
      const [bodies, examples] = await Promise.all([unwrap(client.GET('/api/v1/projects')), example.list()])
      return [...(bodies ?? []).map(toProject), ...examples]
    },
    get: async (projectId) => {
      if (isExampleProject(projectId)) return example.get(projectId)
      return toProject(await fetchProject(projectId))
    },
    create: async ({ name, description }) =>
      toProject(await unwrap(client.POST('/api/v1/projects', { body: { name: name.trim(), description } }))),
    update: async (projectId, { name, description }, version) => {
      if (isExampleProject(projectId)) return example.update(projectId, { name, description })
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
      if (isExampleProject(projectId)) return example.setFavorite(projectId, favorite)
      const params = { params: { path: { id: projectId } } }
      await unwrap(favorite
        ? client.PUT('/api/v1/projects/{id}/favorite', params)
        : client.DELETE('/api/v1/projects/{id}/favorite', params))
    },
    archive: async (projectId) => {
      if (isExampleProject(projectId)) return example.archive(projectId)
      return toProject(await unwrap(client.POST('/api/v1/projects/{id}/archive', { params: { path: { id: projectId } } })))
    },
    restore: async (projectId) => {
      if (isExampleProject(projectId)) return example.restore(projectId)
      return toProject(await unwrap(client.POST('/api/v1/projects/{id}/unarchive', { params: { path: { id: projectId } } })))
    },
    delete: async (projectId, version) => {
      if (isExampleProject(projectId)) return example.delete(projectId)
      await unwrap(client.DELETE('/api/v1/projects/{id}', {
        params: { path: { id: projectId } },
        headers: ifMatch(version),
      }))
      extras.remove(projectId)
    },
    image: async (projectId) => {
      if (isExampleProject(projectId)) return example.image(projectId)
      return readImage(await unwrap(client.GET(titleImage, { ...inProject(projectId), parseAs: 'blob' })))
    },
    setImage: async (projectId, file) => {
      if (isExampleProject(projectId)) return example.setImage(projectId, file)
      await unwrap(client.PUT(titleImage, {
        ...inProject(projectId),
        // The schema types the binary field as a string; the serializer sends the file itself.
        body: { file: '' },
        bodySerializer: () => {
          const form = new FormData()
          form.append('file', file)
          return form
        },
      }))
    },
    removeImage: async (projectId) => {
      if (isExampleProject(projectId)) return example.removeImage(projectId)
      await unwrap(client.DELETE(titleImage, inProject(projectId)))
    },
  }
}
