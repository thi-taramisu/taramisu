import { QueryClient, QueryClientProvider } from '@tanstack/react-query'
import { render, screen, waitFor, within } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { http, HttpResponse } from 'msw'
import { setupServer } from 'msw/node'
import { createMemoryRouter, MemoryRouter, Route, RouterProvider, Routes } from 'react-router-dom'
import { afterAll, afterEach, beforeAll, expect, it } from 'vitest'
import { ApiProvider } from '../../api/ApiProvider'
import { createApiClient } from '../../api/client'
import { AuthContext, defaultAuthContext } from '../../auth/useAuth'
import App from '../../App'
import { appRoutes } from '../../appRoutes'
import { SearchProvider } from './SearchProvider'
import { SearchDialog } from './SearchDialog'

const baseUrl = 'http://api.test'
const server = setupServer(
  http.get(baseUrl + '/api/v1/assistant', () => HttpResponse.json({ enabled: false })),
)
const project = { id: 'bba681c8-9bf4-45f8-8c06-93cd634c4671', name: 'Battery' }

beforeAll(() => server.listen({ onUnhandledFrame: 'error' }))
afterEach(() => server.resetHandlers())
afterAll(() => server.close())

function renderSearch(projectId: string) {
  const user = userEvent.setup()
  const client = createApiClient({ baseUrl })
  const queries = new QueryClient({ defaultOptions: { queries: { retry: false } } })
  const router = createMemoryRouter(appRoutes(
    <Routes>
      <Route path="/" element={<SearchDialog sessionId={1} open projectId={projectId} onOpenChange={() => {}} returnFocus={() => {}} />} />
      <Route path="*" element={<App api={{ client }} createQueryClient={() => queries} />} />
    </Routes>,
  ))
  render(
    <AuthContext.Provider value={{ ...defaultAuthContext, status: 'authenticated' }}>
      <QueryClientProvider client={queries}>
        <ApiProvider api={{ client }}>
          <RouterProvider router={router} />
        </ApiProvider>
      </QueryClientProvider>
    </AuthContext.Provider>,
  )
  return { user, queries }
}

it.each(['projects', 'items', 'assets', 'attack-paths', 'damage-scenarios', 'threat-scenarios'])('opens the backend %s result from a later page', async (type) => {
  const id = type === 'projects' ? project.id : '36b33ebb-085c-4093-a20d-2b109132de61'
  const item = { id: type === 'items' ? id : 'parent', name: 'Live item', display_id: 'IT-1', version: 1, tara_project_id: project.id }
  const element = { id, name: 'Live element', title: 'Live element', version: 1, item_definition_id: item.id }
  const items = baseUrl + '/api/v1/projects/' + project.id + '/item-definitions'
  const children = baseUrl + '/api/v1/item-definitions/' + item.id
  server.use(
    http.get(baseUrl + '/api/v1/projects/' + project.id, () => HttpResponse.json({ ...project, role: 'EDITOR' })),
    http.get(items, () => HttpResponse.json([item])),
    http.get(items + '/' + item.id, () => HttpResponse.json(item)),
    http.get(children + '/:collection', ({ params }) => HttpResponse.json(params.collection === type ? [element] : [])),
    http.get(children + '/' + type + '/' + id, () => HttpResponse.json(element)),
    http.get(children + '/:collection/:id/:relation', () => HttpResponse.json([])),
    http.get(baseUrl + '/api/v1/threat-scenarios/:id/risks', () => HttpResponse.json([])),
    http.get(baseUrl + '/api/v1/projects', () => HttpResponse.json([project])),
    http.get(baseUrl + '/api/v1/search', ({ request }) => {
      const params = new URL(request.url).searchParams
      expect(params.get('q')).toBe('Battery')
      expect(params.get('project_id')).toBe(project.id)
      const next = params.get('offset') === '1'
      return HttpResponse.json({
        total: 2, next_offset: next ? null : 1,
        results: [{ project, type, item: { id: 'parent', name: 'Parent' }, id: next ? id : 'first', name: next ? 'Battery match' : 'Battery first', display_id: null }],
      })
    }),
  )
  const { user, queries } = renderSearch(project.id)
  await screen.findByRole('button', { name: 'Remove Battery filter' })
  await user.type(screen.getByRole('combobox'), 'Battery')
  await user.click(await screen.findByRole('button', { name: /load more/i }))
  await user.click(await screen.findByRole('option', { name: /Battery match/ }))
  expect(await screen.findByRole('navigation', { name: 'Project elements' })).toBeInTheDocument()
  const destination = type === 'projects'
    ? await screen.findByRole('heading', { name: project.name })
    : await screen.findByRole('heading', { name: type === 'items' ? 'Live item, Item IT-1' : 'Live element' })
  expect(destination).toBeInTheDocument()
  await waitFor(() => expect(queries.isFetching()).toBe(0))
})

it('searches from an example workspace even when the project directory fails', async () => {
  let searches = 0
  server.use(
    http.get(baseUrl + '/api/v1/projects/' + project.id, () => HttpResponse.json(project)),
    http.get(baseUrl + '/api/v1/projects/' + project.id + '/item-definitions', () => HttpResponse.json([])),
    http.get(baseUrl + '/api/v1/projects', () => new HttpResponse(null, { status: 500 })),
    http.get(baseUrl + '/api/v1/search', ({ request }) => {
      const params = new URL(request.url).searchParams
      expect(params.has('project_id')).toBe(false)
      expect(params.get('q')).toBe('Battery')
      if (++searches === 1) return new HttpResponse(null, { status: 500 })
      return HttpResponse.json({ results: [{ ...project, project, type: 'projects', display_id: null }], total: 1, next_offset: null })
    }),
  )
  const { user } = renderSearch('07e5803a-42d6-48f7-be7a-80b391a4cf41')
  await screen.findByText('Enter a name, title, or display ID to search.')
  await screen.findByText('Project filters could not be loaded.')
  const input = screen.getByRole('combobox')
  await user.click(input)
  await user.paste('a'.repeat(101))
  await screen.findByText('Shorten the search to 100 characters or fewer.')
  await user.clear(input)
  await user.paste('\u0301')
  await screen.findByText('Enter a searchable name, title, or display ID.')
  expect(searches).toBe(0)
  await user.clear(input)
  await user.type(input, 'Battery')
  const error = await screen.findByText('Search could not be loaded. Please try again.')
  await user.click(within(error.parentElement!).getByRole('button', { name: 'Retry' }))
  await user.click(await screen.findByRole('option', { name: /Battery/ }))
  expect(await screen.findByRole('heading', { name: project.name })).toBeInTheDocument()
})

it('searches across live projects when the workspace UUID belongs only to a mock project', async () => {
  server.use(
    http.get(baseUrl + '/api/v1/projects', () => HttpResponse.json([project])),
    http.get(baseUrl + '/api/v1/search', ({ request }) => {
      expect(new URL(request.url).searchParams.has('project_id')).toBe(false)
      return HttpResponse.json({ results: [{ ...project, project, type: 'projects', display_id: null }], total: 1, next_offset: null })
    }),
  )
  const { user } = renderSearch('07e5803a-42d6-48f7-be7a-80b391a4cf41')
  await user.type(screen.getByRole('combobox'), 'Battery')
  expect(await screen.findByRole('option', { name: /Battery/ })).toBeInTheDocument()
})

it('closes the search session when authentication expires', async () => {
  server.use(http.get(baseUrl + '/api/v1/projects', () => HttpResponse.json([])))
  const user = userEvent.setup()
  const client = createApiClient({ baseUrl })
  const queries = new QueryClient()
  function app(status: 'authenticated' | 'unauthenticated') {
    return <AuthContext.Provider value={{ ...defaultAuthContext, status }}>
      <QueryClientProvider client={queries}>
        <ApiProvider api={{ client }}>
          <MemoryRouter><SearchProvider><main /></SearchProvider></MemoryRouter>
        </ApiProvider>
      </QueryClientProvider>
    </AuthContext.Provider>
  }
  const view = render(app('authenticated'))
  await user.keyboard('{Control>}k{/Control}')
  await screen.findByRole('combobox')
  view.rerender(app('unauthenticated'))
  expect(screen.queryByRole('dialog')).not.toBeInTheDocument()
})
