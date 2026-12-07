import { QueryClient } from '@tanstack/react-query'
import { render } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { MemoryRouter, useLocation } from 'react-router-dom'
import App from '../App'
import { createApiClient } from '../api/client'
import { createMockItemApi } from '../api/mocks/mockItemApi'
import type { ProjectService } from '../api/services/projects'
import type { AuthProviderProps } from '../auth/AuthContext'
import { AuthProvider } from '../auth/AuthContext'

// eslint-disable-next-line react/only-export-components
function LocationDisplay() {
  const { pathname, search } = useLocation()
  return <output data-testid="location">{pathname + search}</output>
}

/** Renders the whole app at `path` with fresh mock item and project APIs and a fresh query cache. */
export function renderApp(path: string, api = createMockItemApi(), projects: ProjectService = api.projects,
  auth: Omit<AuthProviderProps, 'children'> = {}) {
  let queryClient: QueryClient
  function createQueryClient() {
    queryClient = new QueryClient({ defaultOptions: { queries: { retry: false } } })
    return queryClient
  }
  const user = userEvent.setup()
  render(
    <AuthProvider initialTokens={{
      accessToken: 'test-session', refreshToken: null, idToken: null, expiresAt: Date.now() + 3_600_000,
    }} {...auth}>
      <MemoryRouter initialEntries={[path]}>
        <App api={{ client: createApiClient({ baseUrl: 'http://api.test' }), ...api, projects }} createQueryClient={createQueryClient} />
        <LocationDisplay />
      </MemoryRouter>
    </AuthProvider>,
  )
  return { api, projects, get queryClient() { return queryClient }, user }
}
