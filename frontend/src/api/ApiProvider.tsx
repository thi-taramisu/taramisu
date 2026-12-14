import { createContext, useContext, useEffect, useMemo, useRef, type ReactNode } from 'react'
import { useQueryClient } from '@tanstack/react-query'
import { createApiClient, type ApiClient } from './client'
import { createItemApi } from './items'
import { createSearchApi } from './search'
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
 * App services for projects, items, assets, damage scenarios and attack paths. The example
 * project stays mocked. Tests pass mocks through `api`.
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
  const { getAccessToken, recoverSession, status, user } = useAuth()
  const queryClient = useQueryClient()
  const session = status === 'authenticated' ? user?.sub ?? 'authenticated' : null
  const previousSession = useRef(session)

  useEffect(() => {
    const previous = previousSession.current
    previousSession.current = session
    if (previous === null || previous === session) return
    const filter = {
      predicate: (query: { queryKey: readonly unknown[] }) =>
        query.queryKey[0] === 'projects' || query.queryKey[0] === 'project-list' || query.queryKey[0] === 'search',
    }
    // Cancel first so a late response cannot restore private data after logout or an account switch.
    void queryClient.cancelQueries(filter)
    // Reset also notifies mounted views; removing alone leaves their last result visible.
    for (const query of queryClient.getQueryCache().findAll(filter)) query.reset()
    queryClient.removeQueries(filter)
  }, [session, queryClient])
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
            if (recovered) void queryClient.invalidateQueries(undefined, { cancelRefetch: false })
          })
        },
      }),
    [api?.client, getAccessToken, queryClient, recoverSession],
  )
  const defaultProjects = useMemo(() => createProjectApi(client, projectMocks), [client, projectMocks])
  const defaultItems = useMemo(() => createItemApi(client, defaultMocks, queryClient), [client, defaultMocks, queryClient])

  const projects = api?.projects ?? defaultProjects
  const search = useMemo(
    () => api?.search ?? (status === 'authenticated'
      ? createSearchApi(client)
      : defaultMocks.searchWith(api?.projects ?? projectMocks.example)),
    [api?.projects, api?.search, client, defaultMocks, projectMocks, status],
  )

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
