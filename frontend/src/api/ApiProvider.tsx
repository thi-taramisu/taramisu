import { QueryClientContext } from '@tanstack/react-query'
import { createContext, useContext, useMemo, type ReactNode } from 'react'
import { createApiClient, type ApiClient } from './client'
import { createItemApi } from './items'
import { createMockItemApi } from './mocks/mockItemApi'
import { createExampleProjectApi } from './mocks/mockProjectApi'
import { createMockProjectExtras } from './mocks/mockProjectExtras'
import { createProjectApi } from './projects'
import type { AssetService } from './services/assets'
import type { AttackPathService } from './services/attackPaths'
import type { DamageScenarioService } from './services/damageScenarios'
import type { ItemContentService, ItemService } from './services/items'
import type { ProjectService } from './services/projects'
import type { SearchService } from './services/search'
import type { ThreatScenarioService } from './services/threatScenarios'
import { useAuth } from '@/auth/useAuth'

/**
 * Everything the app reads from the backend. `client`, `projects` and `items` talk to the real backend, with
 * the example project and everything below the items still mocked. Tests pass mocks through `api`.
 */
export interface Api {
  client: ApiClient
  projects: ProjectService
  search: SearchService
  items: ItemService
  content: ItemContentService
  assets: AssetService
  damageScenarios: DamageScenarioService
  threatScenarios: ThreatScenarioService
  attackPaths: AttackPathService
}

const ApiContext = createContext<Api | null>(null)


export function ApiProvider({
  api,
  children,
}: {
  api?: Partial<Api>
  children: ReactNode
}) {
  const { getAccessToken, recoverSession } = useAuth()
  // Absent in tests that render the API without queries.
  const queryClient = useContext(QueryClientContext)
  // Created once, so the mocked parts of the projects survive a new client.
  const projectMocks = useMemo(
    () => ({ extras: createMockProjectExtras(), example: createExampleProjectApi() }),
    [],
  )
  // Created once, so edits in the item mocks survive a new project service.
  const defaultMocks = useMemo(() => createMockItemApi(), [])

  const client = useMemo(
    () =>
      api?.client ??
      createApiClient({
        // The token at request time, renewed first if needed: requests must not send a replaced or expired one.
        getToken: getAccessToken,
        // An expired token, or one another tab has replaced, is renewed first; the failed queries then load again.
        onUnauthorized: (rejectedToken) => {
          void recoverSession(rejectedToken).then((recovered) => {
            // Several requests may fail with the same token; queries already loading again are not restarted.
            if (recovered) void queryClient?.invalidateQueries(undefined, { cancelRefetch: false })
          })
        },
      }),
    [api?.client, getAccessToken, queryClient, recoverSession],
  )
  const defaultProjects = useMemo(() => createProjectApi(client, projectMocks), [client, projectMocks])
  const defaultItems = useMemo(() => createItemApi(client, defaultMocks), [client, defaultMocks])

  const projects = api?.projects ?? defaultProjects
  // The mock search reads the user's projects, so it uses the current project service.
  const search = useMemo(() => api?.search ?? defaultMocks.searchWith(projects), [api?.search, defaultMocks, projects])

  const value = useMemo<Api>(
    () => ({
      client,
      projects,
      search,
      items: api?.items ?? defaultItems.items,
      content: api?.content ?? defaultItems.content,
      assets: api?.assets ?? defaultItems.assets,
      damageScenarios: api?.damageScenarios ?? defaultItems.damageScenarios,
      threatScenarios: api?.threatScenarios ?? defaultItems.threatScenarios,
      attackPaths: api?.attackPaths ?? defaultItems.attackPaths,
    }),
    [api?.assets, api?.attackPaths, api?.content, api?.damageScenarios, api?.items, api?.threatScenarios, client, defaultItems, projects, search],
  )

  return <ApiContext.Provider value={value}>{children}</ApiContext.Provider>
}

// eslint-disable-next-line react/only-export-components
export function useApi() {
  const api = useContext(ApiContext)
  if (!api) throw new Error('useApi must be used inside <ApiProvider>')
  return api
}
