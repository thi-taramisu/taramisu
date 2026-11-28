import { QueryClient, QueryClientProvider } from '@tanstack/react-query'
import { render, screen, within } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { http, HttpResponse } from 'msw'
import { setupServer } from 'msw/node'
import { MemoryRouter, Route, Routes, useLocation } from 'react-router-dom'
import { afterAll, afterEach, beforeAll, expect, it } from 'vitest'
import { ApiProvider } from '../../api/ApiProvider'
import { createApiClient } from '../../api/client'
import { AuthContext, defaultAuthContext } from '../../auth/useAuth'
import { SearchDialog } from './SearchDialog'

const baseUrl = 'http://api.test'
const server = setupServer()
const project = { id: 'bba681c8-9bf4-45f8-8c06-93cd634c4671', name: 'Battery' }

beforeAll(() => server.listen({ onUnhandledRequest: 'error' }))
afterEach(() => server.resetHandlers())
afterAll(() => server.close())

function Destination() {
  return <output>{useLocation().pathname}</output>
}

function renderSearch(projectId: string) {
  const user = userEvent.setup()
  render(
    <AuthContext.Provider value={{ ...defaultAuthContext, status: 'authenticated' }}>
      <ApiProvider api={{ client: createApiClient({ baseUrl }) }}>
        <QueryClientProvider client={new QueryClient()}>
          <MemoryRouter><Routes>
            <Route path="/" element={<SearchDialog sessionId={1} open projectId={projectId} onOpenChange={() => {}} returnFocus={() => {}} />} />
            <Route path="*" element={<Destination />} />
          </Routes></MemoryRouter>
        </QueryClientProvider>
      </ApiProvider>
    </AuthContext.Provider>,
  )
  return user
}

it.each(['projects', 'assets'])('opens the backend %s result from a later page', async (type) => {
  const id = type === 'projects' ? project.id : '36b33ebb-085c-4093-a20d-2b109132de61'
  server.use(
    http.get(baseUrl + '/api/v1/projects', () => HttpResponse.json([project])),
    http.get(baseUrl + '/api/v1/search', ({ request }) => {
      const params = new URL(request.url).searchParams
      expect(params.get('q')).toBe('Battery')
      expect(params.get('project_id')).toBe(project.id)
      const next = params.get('offset') === '1'
      return HttpResponse.json({
        total: 2, next_offset: next ? null : 1,
        results: [{ project, type, id: next ? id : 'first', name: next ? 'Battery match' : 'Battery first', display_id: null }],
      })
    }),
  )
  const user = renderSearch(project.id)
  await screen.findByRole('button', { name: 'Remove Battery filter' })
  await user.type(screen.getByRole('combobox'), 'Battery')
  await user.click(await screen.findByRole('button', { name: /load more/i }))
  await user.click(await screen.findByRole('option', { name: /Battery match/ }))
  const path = '/projects/' + project.id
  expect(await screen.findByText(type === 'projects' ? path : path + '/assets/' + id)).toBeInTheDocument()
})

it('searches from an example workspace even when the project directory fails', async () => {
  let searches = 0
  server.use(
    http.get(baseUrl + '/api/v1/projects', () => new HttpResponse(null, { status: 500 })),
    http.get(baseUrl + '/api/v1/search', ({ request }) => {
      const params = new URL(request.url).searchParams
      expect(params.has('project_id')).toBe(false)
      expect(params.get('q')).toBe('Battery')
      if (++searches === 1) return new HttpResponse(null, { status: 500 })
      return HttpResponse.json({ results: [{ ...project, project, type: 'projects', display_id: null }], total: 1, next_offset: null })
    }),
  )
  const user = renderSearch('headlamp')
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
  expect(await screen.findByText('/projects/' + project.id)).toBeInTheDocument()
})
