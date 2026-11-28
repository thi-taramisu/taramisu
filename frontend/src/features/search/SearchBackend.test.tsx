import { QueryClient, QueryClientProvider } from '@tanstack/react-query'
import { render, screen } from '@testing-library/react'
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
  const user = userEvent.setup()
  render(
    <AuthContext.Provider value={{ ...defaultAuthContext, status: 'authenticated' }}>
      <ApiProvider api={{ client: createApiClient({ baseUrl }) }}>
        <QueryClientProvider client={new QueryClient()}>
          <MemoryRouter><Routes>
            <Route path="/" element={<SearchDialog sessionId={1} open projectId={project.id} onOpenChange={() => {}} returnFocus={() => {}} />} />
            <Route path="*" element={<Destination />} />
          </Routes></MemoryRouter>
        </QueryClientProvider>
      </ApiProvider>
    </AuthContext.Provider>,
  )
  await screen.findByRole('button', { name: 'Remove Battery filter' })
  await user.type(screen.getByRole('combobox'), 'Battery')
  await user.click(await screen.findByRole('button', { name: /load more/i }))
  await user.click(await screen.findByRole('option', { name: /Battery match/ }))
  const path = '/projects/' + project.id
  expect(await screen.findByText(type === 'projects' ? path : path + '/assets/' + id)).toBeInTheDocument()
})
