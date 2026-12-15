import { QueryClient, QueryClientProvider } from '@tanstack/react-query'
import { render, screen, waitFor } from '@testing-library/react'
import { http, HttpResponse } from 'msw'
import { setupServer } from 'msw/node'
import { afterAll, afterEach, beforeAll, beforeEach, describe, expect, it } from 'vitest'
import { MemoryRouter, Route, Routes } from 'react-router-dom'
import { ApiProvider } from '../../api/ApiProvider'
import { createApiClient } from '../../api/client'
import { createMockItemApi } from '../../api/mocks/mockItemApi'
import { AuthContext, defaultAuthContext, type AuthContextValue } from '../../auth/useAuth'
import { AssistantProvider } from '../assistant/AssistantProvider'
import { WorkspaceLayout } from './WorkspaceLayout'

const baseUrl = 'http://api.test'
const statusUrl = `${baseUrl}/api/v1/assistant`
const server = setupServer()

beforeAll(() => server.listen({ onUnhandledFrame: 'error' }))
beforeEach(() => {
  localStorage.clear()
})
afterEach(() => server.resetHandlers())
afterAll(() => server.close())

const signedIn: AuthContextValue = { ...defaultAuthContext, status: 'authenticated', accessToken: 'token' }

function renderWorkspace(auth = signedIn) {
  const queryClient = new QueryClient({ defaultOptions: { queries: { retry: false } } })
  render(
    <QueryClientProvider client={queryClient}>
      <AuthContext.Provider value={auth}>
        <ApiProvider api={{ client: createApiClient({ baseUrl }), ...createMockItemApi() }}>
          <MemoryRouter initialEntries={['/projects/headlamp']}>
            <AssistantProvider>
              <Routes>
                <Route path="/projects/:projectId" element={<WorkspaceLayout />} />
              </Routes>
            </AssistantProvider>
          </MemoryRouter>
        </ApiProvider>
      </AuthContext.Provider>
    </QueryClientProvider>,
  )
}

/** Waits until the workspace has loaded its project, so a missing button is not just a slow render. */
async function waitForWorkspace() {
  await screen.findByRole('navigation', { name: 'Project elements' })
}

// The assistant is behind the backend flag ASSISTANT_ENABLED (#393): the workspace shows it only when the API says so.
describe('WorkspaceLayout assistant', () => {
  it('shows the assistant when the API reports it as enabled', async () => {
    server.use(http.get(statusUrl, () => HttpResponse.json({ enabled: true })))
    renderWorkspace()

    expect(await screen.findByRole('button', { name: 'Ask the assistant' })).toBeInTheDocument()
  })

  it('hides the assistant when the API reports it as disabled, even if the panel was left open', async () => {
    localStorage.setItem('taramisu.assistant.open', '1')
    let asked = false
    server.use(http.get(statusUrl, () => {
      asked = true
      return HttpResponse.json({ enabled: false })
    }))
    renderWorkspace()

    await waitForWorkspace()
    await waitFor(() => expect(asked).toBe(true))
    expect(screen.queryByRole('button', { name: 'Ask the assistant' })).not.toBeInTheDocument()
    expect(screen.queryByRole('complementary', { name: 'Assistant' })).not.toBeInTheDocument()
  })

  it('hides the assistant when the status cannot be loaded', async () => {
    let asked = false
    server.use(http.get(statusUrl, () => {
      asked = true
      return HttpResponse.json({ detail: 'internal server error' }, { status: 500 })
    }))
    renderWorkspace()

    await waitForWorkspace()
    await waitFor(() => expect(asked).toBe(true))
    expect(screen.queryByRole('button', { name: 'Ask the assistant' })).not.toBeInTheDocument()
  })

  it('hides the assistant without asking the API when nobody is signed in', async () => {
    renderWorkspace({ ...defaultAuthContext, status: 'unauthenticated' })

    await waitForWorkspace()
    expect(screen.queryByRole('button', { name: 'Ask the assistant' })).not.toBeInTheDocument()
  })
})
