import type { Page } from '@playwright/test'

interface ProjectBody {
  id: string
  name: string
  description?: string
  role: 'OWNER' | 'EDITOR' | 'VIEWER'
  created_at: string
  archived_at: string | null
  is_favorite: boolean
  version: number
  title_image_url?: string
}

/** The file of a multipart upload, read like the backend does: the part named `file`. */
function uploadedFile(contentType: string, body: Buffer) {
  const boundary = /boundary=(?:"([^"]+)"|([^;]+))/.exec(contentType)
  if (!boundary) return null
  const text = body.toString('latin1')
  const delimiter = `--${boundary[1] ?? boundary[2]}`
  for (const part of text.split(delimiter).slice(1, -1)) {
    const headerEnd = part.indexOf('\r\n\r\n')
    const headers = part.slice(0, headerEnd)
    if (!/name="file"/.test(headers)) continue
    const start = text.indexOf(part) + headerEnd + 4
    return {
      type: /^Content-Type:\s*(\S+)/im.exec(headers)?.[1] ?? '',
      bytes: body.subarray(start, text.indexOf(part) + part.length - 2),
    }
  }
  return null
}

/**
 * Serves `/api/v1/projects` from memory, since `vite preview` runs without the backend. Follows
 * `backend/openapi.json`: list, create, get, rename, archive, restore, delete, favorite and title image.
 */
export async function stubProjectsApi(page: Page) {
  const projects = new Map<string, ProjectBody>()
  const images = new Map<string, { type: string; bytes: Buffer }>()
  const notFound = { status: 404, json: { status: 404, title: 'Not Found', detail: 'project not found' } }

  await page.route(/\/api\/v1\/projects(\/[^/?]+(?:\/(?:(?:un)?archive|favorite|title-image))?)?(\?.*)?$/, async (route) => {
    const request = route.request()
    const [, , , , id, action] = new URL(request.url()).pathname.split('/')
    if (!id) {
      if (request.method() === 'GET') return route.fulfill({ json: [...projects.values()] })
      const { name, description } = request.postDataJSON() as { name: string; description?: string }
      const project: ProjectBody = {
        id: crypto.randomUUID(),
        name,
        description,
        role: 'OWNER',
        created_at: new Date().toISOString(),
        archived_at: null,
        is_favorite: false,
        version: 1,
      }
      projects.set(project.id, project)
      return route.fulfill({ status: 201, json: project })
    }
    const project = projects.get(id)
    if (!project) return route.fulfill(notFound)
    if (action === 'favorite') {
      project.is_favorite = request.method() === 'PUT'
      return route.fulfill({ status: 204 })
    }
    if (action === 'title-image') {
      const image = images.get(id)
      if (request.method() === 'GET') return image ? route.fulfill({ contentType: image.type, body: image.bytes }) : route.fulfill(notFound)
      if (request.method() === 'PUT') {
        const file = uploadedFile(request.headers()['content-type'] ?? '', request.postDataBuffer() ?? Buffer.alloc(0))
        if (!file || !['image/png', 'image/jpeg'].includes(file.type)) return route.fulfill({ status: 400 })
        images.set(id, file)
        project.title_image_url = `/api/v1/projects/${id}/title-image`
        project.version += 1
        return route.fulfill({ json: { url: project.title_image_url } })
      }
      if (image) project.version += 1
      images.delete(id)
      delete project.title_image_url
      return route.fulfill({ status: 204 })
    }
    if (request.method() !== 'GET') project.version += 1
    if (request.method() === 'POST' && action === 'archive') project.archived_at = new Date().toISOString()
    if (request.method() === 'POST' && action === 'unarchive') project.archived_at = null
    if (request.method() === 'PATCH') Object.assign(project, request.postDataJSON())
    if (request.method() === 'DELETE') {
      projects.delete(id)
      return route.fulfill({ status: 204 })
    }
    return route.fulfill({ json: project })
  })
}
