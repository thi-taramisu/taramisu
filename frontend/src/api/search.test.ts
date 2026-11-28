import { http, HttpResponse } from 'msw'
import { setupServer } from 'msw/node'
import { afterAll, afterEach, beforeAll, expect, it } from 'vitest'
import { createApiClient } from './client'
import { createSearchApi } from './search'

const baseUrl = 'http://api.test'
const server = setupServer()
const createService = () => createSearchApi(createApiClient({ baseUrl }))
const projectIds = ['00000000-0000-4000-8000-000000000001', '00000000-0000-4000-8000-000000000002']
const options = { signal: new AbortController().signal }

beforeAll(() => server.listen({ onUnhandledRequest: 'error' }))
afterEach(() => server.resetHandlers())
afterAll(() => server.close())

it('sends repeated filters and preserves the server page and route identifiers', async () => {
  const project = { id: projectIds[0], name: 'Project' }
  const result = { id: 'a1', type: 'assets', name: 'Sensor', project, item: { id: 'i1', name: 'Controller' } }
  server.use(http.get(baseUrl + '/api/v1/search', ({ request }) => {
    const params = new URL(request.url).searchParams
    expect(params.getAll('project_id')).toEqual(projectIds)
    expect(params.getAll('type')).toEqual(['assets', 'items'])
    expect(params.get('q')).toBe('sensor')
    expect(params.get('offset')).toBe('50')
    return HttpResponse.json({ results: [{ ...result, display_id: 'AS-1' }], total: 105, next_offset: 100 })
  }))
  await expect(createService().search({ query: ' sensor ', projectIds, types: ['assets', 'items'], offset: 50 }, options))
    .resolves.toEqual({ results: [{ ...result, code: 'AS-1' }], total: 105, nextOffset: 100 })
})

it('opens with an empty page without submitting a blank query', async () => {
  await expect(createService().search({ query: ' ', projectIds: [], types: [], offset: 0 }, options))
    .resolves.toEqual({ results: [], total: 0, nextOffset: null })
})
