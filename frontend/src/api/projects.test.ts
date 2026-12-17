import { http, HttpResponse } from 'msw'
import { setupServer } from 'msw/node'
import { afterAll, afterEach, beforeAll, describe, expect, it, vi } from 'vitest'
import { createApiClient } from './client'
import { ApiError } from './errors'
import { createProjectApi } from './projects'
import type { components } from './schema'

type ProjectBody = components['schemas']['TaraProjectBody']

const baseUrl = 'http://api.test'
const projects = `${baseUrl}/api/v1/projects`
const server = setupServer()

const battery: ProjectBody = {
  id: '6f1c2a34-5b6d-4e7f-8a9b-0c1d2e3f4a5b',
  name: 'Battery Security',
  description: 'Battery system TARA',
  role: 'OWNER',
  created_at: '2026-11-10T09:30:00Z',
  archived_at: null,
  default_rating_method: null,
  is_favorite: false,
  version: 1,
}
const shared: ProjectBody = { ...battery, id: '7a2b3c4d-5e6f-4a7b-8c9d-0e1f2a3b4c5d', name: 'Shared', role: 'EDITOR' }

beforeAll(() => server.listen({ onUnhandledFrame: 'error' }))
afterEach(() => {
  server.resetHandlers()
  vi.restoreAllMocks()
})
afterAll(() => server.close())

function createApi() {
  return createProjectApi(createApiClient({ baseUrl }))
}

function serveProjects(...bodies: ProjectBody[]) {
  server.use(
    http.get(projects, () => HttpResponse.json(bodies)),
    http.get(`${projects}/:id`, ({ params }) => {
      const body = bodies.find((project) => project.id === params.id)
      return body
        ? HttpResponse.json(body)
        : HttpResponse.json({ status: 404, title: 'Not Found', detail: 'project not found' }, { status: 404 })
    }),
  )
}

async function rejection(promise: Promise<unknown>) {
  const error = await promise.then(
    () => { throw new Error('expected a rejection') },
    (reason: unknown) => reason,
  )
  expect(error).toBeInstanceOf(ApiError)
  return error as ApiError
}

describe('createProjectApi', () => {
  it('lists the backend projects with default extras and appends the example project', async () => {
    serveProjects(battery)

    const list = await createApi().list()

    expect(list).toEqual([
      {
        id: battery.id,
        version: 1,
        name: 'Battery Security',
        description: 'Battery system TARA',
        role: 'OWNER',
        updatedAt: '2026-11-10T09:30:00Z',
        favorite: false,
        archived: false,
        hasImage: false,
        owner: 'Demo User',
      },
      expect.objectContaining({ id: 'headlamp' }),
    ])
  })

  it('treats a null list and a missing description as empty', async () => {
    server.use(http.get(projects, () => HttpResponse.json(null)))
    expect((await createApi().list()).map((project) => project.id)).toEqual(['headlamp'])

    serveProjects({ ...battery, description: undefined })
    expect(await createApi().get(battery.id)).toMatchObject({ description: '' })
  })

  it('rejects with the status and detail of the problem response', async () => {
    serveProjects()

    const error = await rejection(createApi().get(battery.id))

    expect(error.status).toBe(404)
    expect(error.message).toBe('project not found')
  })

  it('falls back to the title or the status text without a detail', async () => {
    server.use(http.get(projects, () => HttpResponse.json({ title: 'Internal Server Error' }, { status: 500 })))
    expect((await rejection(createApi().list())).message).toBe('Internal Server Error')

    server.use(http.get(projects, () => new HttpResponse(null, { status: 503, statusText: 'Service Unavailable' })))
    expect((await rejection(createApi().list())).message).toBe('Service Unavailable')
  })

  it('creates a project with a trimmed name', async () => {
    let sent: unknown
    server.use(
      http.post(projects, async ({ request }) => {
        sent = await request.json()
        return HttpResponse.json(battery, { status: 201 })
      }),
    )

    const project = await createApi().create({
      name: ' Battery Security ',
      description: 'Battery system TARA',
    })

    expect(sent).toEqual({ name: 'Battery Security', description: 'Battery system TARA' })
    expect(project).toMatchObject({ id: battery.id, hasImage: false })
  })

  it('renames a project with PATCH', async () => {
    let sent: unknown
    server.use(
      http.patch(`${projects}/:id`, async ({ request, params }) => {
        sent = { id: params.id, body: await request.json() }
        return HttpResponse.json({ ...battery, name: 'Battery Pack', description: 'Pack TARA' })
      }),
    )

    const project = await createApi().update(battery.id, { name: 'Battery Pack ', description: 'Pack TARA' })

    expect(sent).toEqual({ id: battery.id, body: { name: 'Battery Pack', description: 'Pack TARA' } })
    expect(project).toMatchObject({ name: 'Battery Pack', description: 'Pack TARA' })
  })

  it('reads versions and sends the edit version as If-Match', async () => {
    const versioned = { ...battery, version: 4 }
    serveProjects(versioned)
    server.use(http.patch(`${projects}/:id`, ({ request }) => {
      expect(request.headers.get('If-Match')).toBe('"4"')
      return HttpResponse.json({ detail: 'stale version' }, { status: 412, headers: { ETag: '"5"' } })
    }))
    const api = createApi()
    const project = await api.get(battery.id)
    expect(project.version).toBe(4)
    await expect(api.update(project.id, { name: 'Old edit', description: '' }, project.version))
      .rejects.toMatchObject({ status: 412 })
  })

  it('archives and restores a backend project and reads its persisted state', async () => {
    let project = { ...battery }
    server.use(
      http.get(projects, () => HttpResponse.json([project])),
      http.get(`${projects}/${battery.id}`, () => HttpResponse.json(project)),
      http.post(`${projects}/${battery.id}/archive`, () => {
        project = { ...project, archived_at: '2026-11-28T12:00:00Z' }
        return HttpResponse.json(project)
      }),
      http.post(`${projects}/${battery.id}/unarchive`, () => {
        project = { ...project, archived_at: null }
        return HttpResponse.json(project)
      }),
    )
    const api = createApi()

    expect(await api.archive(battery.id)).toMatchObject({ archived: true })
    expect(await createApi().get(battery.id)).toMatchObject({ archived: true })
    expect((await api.list())[0]).toMatchObject({ archived: true })
    expect(await api.restore(battery.id)).toMatchObject({ archived: false })
    expect((await api.list())[0]).toMatchObject({ archived: false })
  })

  it('preserves lifecycle errors returned by the backend', async () => {
    serveProjects(shared)
    server.use(
      http.post(`${projects}/${shared.id}/archive`, () =>
        HttpResponse.json({ detail: 'only owners can archive' }, { status: 403 })),
      http.post(`${projects}/${shared.id}/unarchive`, () =>
        HttpResponse.json({ detail: 'only owners can unarchive' }, { status: 403 })),
    )
    const api = createApi()

    expect((await rejection(api.archive(shared.id))).status).toBe(403)
    expect((await rejection(api.restore(shared.id))).status).toBe(403)
    expect(await api.get(shared.id)).toMatchObject({ archived: false })
  })

  it('deletes a project with its version', async () => {
    let ifMatch: string | null = null
    server.use(http.delete(`${projects}/:id`, ({ request }) => {
      ifMatch = request.headers.get('If-Match')
      return new HttpResponse(null, { status: 204 })
    }))

    await createApi().delete(battery.id, 3)

    expect(ifMatch).toBe('"3"')
  })

  it('rejects a failed delete', async () => {
    server.use(
      http.delete(`${projects}/:id`, () =>
        HttpResponse.json({ detail: 'only owners can delete' }, { status: 403 })),
    )

    expect((await rejection(createApi().delete(battery.id))).status).toBe(403)
  })

  it('reads whether a project has a title image from its URL', async () => {
    serveProjects({ ...battery, title_image_url: `/api/v1/projects/${battery.id}/title-image` }, shared)

    expect((await createApi().list()).map((project) => project.hasImage)).toEqual([true, false, false])
  })

  it('loads the title image as a data URL', async () => {
    const png = new Uint8Array([0x89, 0x50, 0x4e, 0x47])
    server.use(http.get(`${projects}/:id/title-image`, () =>
      new HttpResponse(png, { headers: { 'Content-Type': 'image/png' } })))

    expect(await createApi().image(battery.id)).toBe('data:image/png;base64,iVBORw==')
  })

  it('does not load a title image of another type', async () => {
    server.use(http.get(`${projects}/:id/title-image`, () =>
      new HttpResponse('<svg/>', { headers: { 'Content-Type': 'image/svg+xml' } })))

    expect((await rejection(createApi().image(battery.id))).status).toBe(415)
  })

  it('uploads the title image as the multipart field file', async () => {
    // At the client: jsdom replaces FormData and File, which Node's fetch cannot send; a browser has only the one kind.
    const client = createApiClient({ baseUrl })
    const put = vi.spyOn(client, 'PUT').mockResolvedValue({ data: { url: '' }, response: new Response(null, { status: 200 }) } as never)
    const file = new File(['image'], 'battery.png', { type: 'image/png' })

    await createProjectApi(client).setImage(battery.id, file)

    const [path, init] = put.mock.calls[0] as unknown as [string, { params: unknown; body: unknown; bodySerializer: (body: unknown) => FormData }]
    expect(path).toBe('/api/v1/projects/{project_id}/title-image')
    expect(init.params).toEqual({ path: { project_id: battery.id } })
    const form = init.bodySerializer(init.body)
    expect(form).toBeInstanceOf(FormData)
    expect([...form.keys()]).toEqual(['file'])
    expect(form.get('file')).toBe(file)
  })

  it('rejects a title image the backend refuses', async () => {
    server.use(http.put(`${projects}/:id/title-image`, () =>
      HttpResponse.json({ detail: 'image is too large' }, { status: 413 })))

    const error = await rejection(createApi().setImage(battery.id, new File(['image'], 'battery.png', { type: 'image/png' })))

    expect(error).toMatchObject({ status: 413, message: 'image is too large' })
  })

  it('removes the title image', async () => {
    let removed = false
    server.use(http.delete(`${projects}/:id/title-image`, () => {
      removed = true
      return new HttpResponse(null, { status: 204 })
    }))

    await createApi().removeImage(battery.id)

    expect(removed).toBe(true)
  })

  it('marks and unmarks a favorite in the backend and reads it from the project', async () => {
    let favorite = false
    const calls: string[] = []
    server.use(
      http.get(`${projects}/${battery.id}`, () => HttpResponse.json({ ...battery, is_favorite: favorite })),
      http.put(`${projects}/${battery.id}/favorite`, () => {
        calls.push('PUT')
        favorite = true
        return new HttpResponse(null, { status: 204 })
      }),
      http.delete(`${projects}/${battery.id}/favorite`, () => {
        calls.push('DELETE')
        favorite = false
        return new HttpResponse(null, { status: 204 })
      }),
    )
    const api = createApi()

    await api.setFavorite(battery.id, true)
    expect(await api.get(battery.id)).toMatchObject({ favorite: true })
    await api.setFavorite(battery.id, false)
    expect(await api.get(battery.id)).toMatchObject({ favorite: false })
    expect(calls).toEqual(['PUT', 'DELETE'])
  })

  it('rejects a favorite the backend refuses', async () => {
    server.use(
      http.put(`${projects}/${battery.id}/favorite`, () =>
        HttpResponse.json({ detail: 'project is archived' }, { status: 409 })),
    )

    expect((await rejection(createApi().setFavorite(battery.id, true))).status).toBe(409)
  })

  it('serves the example project from memory without calling the backend', async () => {
    const api = createApi()

    expect(await api.get('headlamp')).toMatchObject({ name: 'Headlamp System' })
    expect(await api.update('headlamp', { name: 'Headlamp', description: '' })).toMatchObject({ name: 'Headlamp' })
    await api.setFavorite('headlamp', false)
    expect(await api.get('headlamp')).toMatchObject({ favorite: false })
    expect(await api.archive('headlamp')).toMatchObject({ archived: true })
    expect(await api.restore('headlamp')).toMatchObject({ archived: false })
    await api.delete('headlamp')
    expect((await rejection(api.get('headlamp'))).status).toBe(404)
  })
})
