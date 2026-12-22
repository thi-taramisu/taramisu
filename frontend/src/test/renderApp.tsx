import type { AttachmentService } from '../api/models/attachment'
import { QueryClient } from '@tanstack/react-query'
import { render } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { createMemoryRouter, RouterProvider, useLocation } from 'react-router-dom'
import App from '../App'
import { appRoutes } from '../appRoutes'
import { createApiClient } from '../api/client'
import { createMockItemApi } from '@/test/mocks/mockItemApi'
import type { ItemApi } from '../api/services/items'
import type { ProjectService } from '../api/services/projects'
import type { AuthProviderProps } from '../auth/AuthContext'
import { AuthProvider } from '../auth/AuthContext'

// eslint-disable-next-line react/only-export-components
function LocationDisplay() {
  const { pathname, search } = useLocation()
  return <output data-testid="location">{pathname + search}</output>
}

/** Pass the item API's query client when the test needs to exercise shared cache invalidation. */
export function renderApp(
  path: string,
  api: ItemApi & Pick<ReturnType<typeof createMockItemApi>, 'projects' | 'search'> & { attachments?: AttachmentService } = createMockItemApi(),
  projects: ProjectService = api.projects,
  auth: Omit<AuthProviderProps, 'children'> = {},
  initialClient?: QueryClient,
) {
  let queryClient: QueryClient
  function createQueryClient() {
    queryClient = initialClient ?? new QueryClient({ defaultOptions: { queries: { retry: false } } })
    initialClient = undefined
    return queryClient
  }
  const user = userEvent.setup()
  const router = createMemoryRouter(appRoutes(
    <>
      <App api={{ client: createApiClient({ baseUrl: 'http://api.test' }), ...api, projects }} createQueryClient={createQueryClient} />
      <LocationDisplay />
    </>,
  ), { initialEntries: [path] })
  render(
    <AuthProvider initialTokens={{
      accessToken: 'test-session', refreshToken: null, idToken: null, expiresAt: Date.now() + 3_600_000,
    }} {...auth}>
      <RouterProvider router={router} />
    </AuthProvider>,
  )
  return { api, projects, router, get queryClient() { return queryClient }, user }
}
