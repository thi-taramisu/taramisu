import { http, HttpResponse } from 'msw'
import { setupServer } from 'msw/node'
import { afterAll, afterEach, beforeAll, beforeEach, describe, expect, it } from 'vitest'
import { createApiClient } from './client'
import { createItemApi } from './items'
import { createMockItemApi } from './mocks/mockItemApi'
import type { AttackFeasibilityRatingBody } from './models/attackPath'
import type { components } from './schema'

const baseUrl = 'http://api.test'
const projectId = 'project-1'
const item = { id: 'item-1', tara_project_id: projectId, display_id: 'IT-1', version: 1, name: 'ECU', scope_type: 'ITEM', created_at: '2026-11-29T10:00:00Z' }
const paths = `${baseUrl}/api/v1/item-definitions/${item.id}/attack-paths`
const path: components['schemas']['AttackPathBody'] = { id: 'path-1', item_definition_id: item.id, display_id: 'AP-100', version: 3, title: 'Diagnostic exploit', is_partial_early_stage: true, initial_rating_method: 'ATTACK_POTENTIAL' }
const url = `${paths}/${path.id}`
const ratingUrl = `${url}/feasibility-rating`
const ratingBody: AttackFeasibilityRatingBody = {
  ap_elapsed_time: 0, ap_specialist_expertise: 3, ap_knowledge_of_item: 0, ap_window_of_opportunity: 1,
  ap_equipment: 0, ap_total_score: 4, feasibility_rating: 'HIGH', rationale: null,
}
const server = setupServer()
const createApi = () => createItemApi(createApiClient({ baseUrl, getToken: () => 'test-token' }), createMockItemApi())

beforeAll(() => server.listen({ onUnhandledFrame: 'error' }))
beforeEach(() => server.use(
  http.get(`${baseUrl}/api/v1/projects/${projectId}/item-definitions`, () => HttpResponse.json([item])),
  http.get(`${baseUrl}/api/v1/projects/${projectId}/item-definitions/${item.id}`, () => HttpResponse.json(item)),
  http.get(`${baseUrl}/api/v1/item-definitions/${item.id}/assets`, () => HttpResponse.json([])),
  http.get(`${baseUrl}/api/v1/item-definitions/${item.id}/damage-scenarios`, () => HttpResponse.json([])),
  http.get(`${baseUrl}/api/v1/item-definitions/${item.id}/damage-scenario-asset-properties`, () => HttpResponse.json([])),
  http.get(paths, () => HttpResponse.json([path])),
  http.get(url, () => HttpResponse.json(path)),
))
afterEach(() => server.resetHandlers())
afterAll(() => server.close())

describe('real attack paths', () => {
  it('uses backend display IDs and normalizes omitted definition fields', async () => {
    expect(await createApi().attackPaths.get(projectId, path.id)).toMatchObject({ id: path.id, code: 'AP-100', version: 3, analysis_approach: null, attack_steps_and_weaknesses: null })
  })

  it('loads every list page and exposes paths in the tree and relation candidates', async () => {
    const pages: number[] = []
    const all = Array.from({ length: 101 }, (_, i) => ({ ...path, id: `path-${i}`, display_id: `AP-${i + 1}` }))
    server.use(http.get(paths, ({ request }) => {
      const offset = Number(new URL(request.url).searchParams.get('offset'))
      pages.push(offset)
      return HttpResponse.json(all.slice(offset, offset + 100))
    }))
    const api = createApi()
    expect(await api.attackPaths.list(projectId, item.id)).toHaveLength(101)
    expect(pages).toEqual([0, 100])
    expect(await api.content.children(projectId, item.id)).toContainEqual({ type: 'attack-paths', id: 'path-100', code: 'AP-101', name: path.title })
    expect(await api.content.attackPaths(projectId, item.id)).toHaveLength(101)
  })

  it('finishes a full page with an empty final page and does not hide pagination errors', async () => {
    const offsets: number[] = []
    const all = Array.from({ length: 100 }, (_, i) => ({ ...path, id: `path-${i}` }))
    server.use(http.get(paths, ({ request }) => {
      const offset = Number(new URL(request.url).searchParams.get('offset'))
      offsets.push(offset)
      return HttpResponse.json(offset === 0 ? all : [])
    }))
    const api = createApi()
    expect(await api.attackPaths.list(projectId, item.id)).toHaveLength(100)
    expect(offsets).toEqual([0, 100])
    server.use(http.get(paths, ({ request }) => Number(new URL(request.url).searchParams.get('offset')) === 0
      ? HttpResponse.json(all)
      : HttpResponse.json({ detail: 'second page failed' }, { status: 503 })))
    await expect(api.attackPaths.list(projectId, item.id)).rejects.toMatchObject({ status: 503 })
  })

  it('does not use an item from another project', async () => {
    server.use(http.get(`${baseUrl}/api/v1/projects/other/item-definitions/${item.id}`, () => HttpResponse.json({ detail: 'not found' }, { status: 404 })))
    await expect(createApi().attackPaths.list('other', item.id)).rejects.toMatchObject({ status: 404 })
  })

  it('does not resolve another project’s attack path', async () => {
    const api = createApi()
    await api.attackPaths.list(projectId, item.id)
    server.use(http.get(`${baseUrl}/api/v1/projects/other/item-definitions`, () => HttpResponse.json([])))
    await expect(api.attackPaths.get('other', path.id)).rejects.toMatchObject({ status: 404 })
  })

  it('shares one owner lookup across parallel page reads and reuses it for later calls', async () => {
    let itemLists = 0
    let pathLists = 0
    server.use(
      http.get(`${baseUrl}/api/v1/projects/${projectId}/item-definitions`, () => {
        itemLists++
        return HttpResponse.json([item])
      }),
      http.get(paths, () => { pathLists++; return HttpResponse.json([path]) }),
      http.get(ratingUrl, () => HttpResponse.json({ ...ratingBody, id: 'rating-1', attack_path_id: path.id, version: 1 })),
      http.put(ratingUrl, () => HttpResponse.json({ ...ratingBody, id: 'rating-1', attack_path_id: path.id, version: 2 })),
    )
    const api = createApi()
    const [definition, rating] = await Promise.all([
      api.attackPaths.get(projectId, path.id), api.attackPaths.rating(projectId, path.id),
    ])
    expect(definition.id).toBe(path.id)
    expect(rating?.version).toBe(1)
    await api.attackPaths.get(projectId, path.id)
    await api.attackPaths.updateRating(projectId, path.id, ratingBody, 1)
    expect({ itemLists, pathLists }).toEqual({ itemLists: 1, pathLists: 1 })
  })

  it('remembers the owner from a tree list without caching the definition', async () => {
    const api = createApi()
    await api.attackPaths.list(projectId, item.id)
    server.use(
      http.get(`${baseUrl}/api/v1/projects/${projectId}/item-definitions`, () => HttpResponse.error()),
      http.get(paths, () => HttpResponse.error()),
      http.get(url, () => HttpResponse.json({ ...path, title: 'Renamed elsewhere', version: 4 })),
    )
    expect(await api.attackPaths.get(projectId, path.id)).toMatchObject({ title: 'Renamed elsewhere', version: 4 })
  })

  it('remembers the owner of a newly created path', async () => {
    server.use(http.post(paths, () => HttpResponse.json(path, { status: 201 })))
    const api = createApi()
    await api.attackPaths.create(projectId, { item_definition_id: item.id, title: path.title, threat_scenario_ids: [] })
    server.use(http.get(`${baseUrl}/api/v1/projects/${projectId}/item-definitions`, () => HttpResponse.error()))
    expect(await api.attackPaths.get(projectId, path.id)).toMatchObject({ id: path.id })
  })

  it('rechecks project access even when the owner is known', async () => {
    const api = createApi()
    await api.attackPaths.list(projectId, item.id)
    server.use(http.get(`${baseUrl}/api/v1/projects/${projectId}/item-definitions/${item.id}`, () => HttpResponse.json({ detail: 'forbidden' }, { status: 403 })))
    await expect(api.attackPaths.get(projectId, path.id)).rejects.toMatchObject({ status: 403 })
  })

  it('allows another lookup after a failed request', async () => {
    const api = createApi()
    server.use(http.get(paths, () => HttpResponse.json({ detail: 'temporarily unavailable' }, { status: 503 })))
    await expect(api.attackPaths.get(projectId, path.id)).rejects.toMatchObject({ status: 503 })
    server.use(http.get(paths, () => HttpResponse.json([path])))
    expect(await api.attackPaths.get(projectId, path.id)).toMatchObject({ id: path.id })
  })

  it('forgets the owner after deleting the path', async () => {
    const api = createApi()
    await api.attackPaths.list(projectId, item.id)
    server.use(http.delete(url, () => new HttpResponse(null, { status: 204 })))
    await api.attackPaths.delete(projectId, path.id, 3)
    server.use(http.get(paths, () => HttpResponse.json([])))
    await expect(api.attackPaths.get(projectId, path.id)).rejects.toMatchObject({ status: 404 })
  })

  it('creates a standalone path in its owning item with authentication', async () => {
    server.use(http.post(paths, async ({ request }) => {
      expect(request.headers.get('Authorization')).toBe('Bearer test-token')
      expect(await request.json()).toEqual({ title: 'New exploit' })
      return HttpResponse.json({ ...path, title: 'New exploit' }, { status: 201 })
    }))
    expect(await createApi().attackPaths.create(projectId, { item_definition_id: item.id, title: ' New exploit ', threat_scenario_ids: [] })).toMatchObject({ title: 'New exploit', code: 'AP-100' })
  })

  it('sends the form’s version rather than the version from a newer background read', async () => {
    server.use(http.patch(url, async ({ request }) => {
      expect(request.headers.get('If-Match')).toBe('"2"')
      expect(await request.json()).toEqual({ title: 'Edited', analysis_approach: null, attack_steps_and_weaknesses: [] })
      return HttpResponse.json({ detail: 'changed meanwhile' }, { status: 412 })
    }))
    await expect(createApi().attackPaths.update(projectId, path.id, { title: 'Edited', analysis_approach: null, attack_steps_and_weaknesses: [] }, 2)).rejects.toMatchObject({ status: 412, message: 'changed meanwhile' })
  })

  it('refuses a real write without the displayed record version', async () => {
    await expect(createApi().attackPaths.update(projectId, path.id, { title: 'Edited' })).rejects.toMatchObject({ status: 428 })
  })

  it('deletes using the displayed version', async () => {
    server.use(http.delete(url, ({ request }) => {
      expect(request.headers.get('If-Match')).toBe('"3"')
      return new HttpResponse(null, { status: 204 })
    }))
    await createApi().attackPaths.delete(projectId, path.id, 3)
  })

  it.each([401, 403, 404, 409, 422, 500])('preserves HTTP %s on failed deletion', async (status) => {
    server.use(http.delete(url, () => HttpResponse.json({ detail: 'cannot delete' }, { status })))
    await expect(createApi().attackPaths.delete(projectId, path.id, 3)).rejects.toMatchObject({ status, message: 'cannot delete' })
  })

  it('loads paths with arbitrary backend step JSON but does not overwrite those steps', async () => {
    const legacy = { ...path, id: 'legacy', display_id: 'AP-7', attack_steps_and_weaknesses: { legacy: 'steps' } }
    const patches: unknown[] = []
    server.use(
      http.get(paths, () => HttpResponse.json([legacy, path])),
      http.get(`${paths}/legacy`, () => HttpResponse.json(legacy)),
      http.patch(`${paths}/legacy`, async ({ request }) => {
        patches.push(await request.json())
        return HttpResponse.json({ ...legacy, title: 'Renamed', version: 4 })
      }),
    )
    const api = createApi()

    // Neither the unfamiliar path nor the paths listed after it disappear.
    expect((await api.attackPaths.list(projectId, item.id)).map((entry) => entry.id)).toEqual(['legacy', path.id])
    expect(await api.attackPaths.get(projectId, path.id)).toMatchObject({ id: path.id })
    await expect(api.attackPaths.update(projectId, 'legacy', { attack_steps_and_weaknesses: [] }, 3)).rejects.toMatchObject({ status: 422 })
    expect(await api.attackPaths.update(projectId, 'legacy', { title: 'Renamed' }, 3)).toMatchObject({ title: 'Renamed', unsupported_steps: true, attack_steps_and_weaknesses: null })
    expect(patches).toEqual([{ title: 'Renamed' }])
  })

  it('keeps example mutations in memory, including cascade deletion', async () => {
    const api = createApi()
    expect(await api.attackPaths.list('headlamp', 'i-01')).not.toHaveLength(0)
    await api.attackPaths.updateRating('headlamp', 'ap-01', ratingBody)
    await api.attackPaths.deleteRating('headlamp', 'ap-01')
    expect(await api.attackPaths.rating('headlamp', 'ap-01')).toBeNull()
    await api.attackPaths.delete('headlamp', 'ap-01')
    await expect(api.attackPaths.get('headlamp', 'ap-01')).rejects.toMatchObject({ status: 404 })
    expect((await api.content.children('headlamp', 'i-01')).flatMap((node) => JSON.stringify(node)).join()).not.toContain('ap-01')
  })
})

describe('real feasibility ratings', () => {
  it('returns null only for a missing rating on an existing path', async () => {
    server.use(http.get(ratingUrl, () => HttpResponse.json({ detail: 'rating not found' }, { status: 404 })))
    expect(await createApi().attackPaths.rating(projectId, path.id)).toBeNull()
    await expect(createApi().attackPaths.rating(projectId, 'missing-path')).rejects.toMatchObject({ status: 404 })
  })

  it('normalizes missing factors and preserves zero values and the version', async () => {
    server.use(http.get(ratingUrl, () => HttpResponse.json({ id: 'rating-1', attack_path_id: path.id, ap_elapsed_time: 0, version: 5 })))
    expect(await createApi().attackPaths.rating(projectId, path.id)).toMatchObject({ version: 5, ap_elapsed_time: 0, ap_equipment: null, rationale: null, feasibility_rating: null })
  })

  it('creates only a missing rating with If-None-Match', async () => {
    server.use(http.put(ratingUrl, async ({ request }) => {
      expect(request.headers.get('If-None-Match')).toBe('*')
      expect(request.headers.has('If-Match')).toBe(false)
      expect(await request.json()).toEqual({ ...ratingBody, rating_method: 'ATTACK_POTENTIAL', rationale: undefined })
      return HttpResponse.json({ ...ratingBody, id: 'rating-1', attack_path_id: path.id, version: 1 })
    }))
    expect(await createApi().attackPaths.updateRating(projectId, path.id, ratingBody)).toMatchObject({ version: 1, rationale: null })
  })

  it.each(['CVSS', 'ATTACK_VECTOR'] as const)('uses attack potential even when the path inherited %s', async (initialMethod) => {
    const inherited = { ...path, initial_rating_method: initialMethod }
    server.use(
      http.get(paths, () => HttpResponse.json([inherited])),
      http.get(url, () => HttpResponse.json(inherited)),
      http.put(ratingUrl, async ({ request }) => {
        const body = await request.json() as { rating_method?: string }
        // The backend uses the path's initial method only when the request omits it.
        const method = body.rating_method ?? initialMethod
        if (method !== 'ATTACK_POTENTIAL') return HttpResponse.json({ detail: 'Wrong factors for rating method' }, { status: 422 })
        return HttpResponse.json({ ...body, id: 'rating-1', attack_path_id: path.id, version: 1 })
      }),
    )
    expect(await createApi().attackPaths.updateRating(projectId, path.id, ratingBody)).toMatchObject({ ap_total_score: 4, feasibility_rating: 'HIGH' })
  })

  it('does not turn a remotely deleted cached path into an empty rating', async () => {
    const api = createApi()
    await api.attackPaths.list(projectId, item.id)
    server.use(http.get(url, () => HttpResponse.json({ detail: 'path not found' }, { status: 404 })))
    await expect(api.attackPaths.rating(projectId, path.id)).rejects.toMatchObject({ status: 404, message: 'path not found' })
  })

  it('replaces a rating with the original version and omits cleared factors from PUT', async () => {
    server.use(http.put(ratingUrl, async ({ request }) => {
      expect(request.headers.get('If-Match')).toBe('"5"')
      const body = await request.json()
      expect(body).not.toHaveProperty('ap_elapsed_time')
      expect(body).not.toHaveProperty('ap_total_score')
      expect(body).not.toHaveProperty('feasibility_rating')
      return HttpResponse.json({ ...body as object, id: 'rating-1', attack_path_id: path.id, version: 6 })
    }))
    expect(await createApi().attackPaths.updateRating(projectId, path.id, { ...ratingBody, ap_elapsed_time: null, ap_total_score: null, feasibility_rating: null }, 5)).toMatchObject({ ap_elapsed_time: null, ap_total_score: null, version: 6 })
  })

  it('does not hide rating permission errors as an unrated path', async () => {
    server.use(http.get(ratingUrl, () => HttpResponse.json({ detail: 'forbidden' }, { status: 403 })))
    await expect(createApi().attackPaths.rating(projectId, path.id)).rejects.toMatchObject({ status: 403 })
  })

  it('deletes only the selected rating with its version', async () => {
    server.use(http.delete(ratingUrl, ({ request }) => {
      expect(request.headers.get('If-Match')).toBe('"5"')
      return new HttpResponse(null, { status: 204 })
    }))
    await createApi().attackPaths.deleteRating(projectId, path.id, 5)
  })
})
