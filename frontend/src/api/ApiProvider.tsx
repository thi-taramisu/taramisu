import { createContext, useContext, useMemo, type ReactNode } from 'react'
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
 * Signed-in search, projects and items use the backend client. Signed-out search uses example data.
 * Tests can supply service implementations through `api`.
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
  const { status, accessToken, signOut } = useAuth()
  // Created once, so the mocked parts of the projects survive a new token (and with it a new client).
  const projectMocks = useMemo(
    () => ({ extras: createMockProjectExtras(), example: createExampleProjectApi() }),
    [],
  )
  // Created once, so edits in the item mocks survive a new token (and with it a new project service).
  const defaultMocks = useMemo(() => createMockItemApi(), [])

  const client = useMemo(
    () =>
      api?.client ??
      createApiClient({
        getToken: () => accessToken,
        onUnauthorized: () => {
          void signOut({ localOnly: true })
        },
      }),
    [accessToken, api?.client, signOut],
  )
  const defaultProjects = useMemo(() => createProjectApi(client, projectMocks), [client, projectMocks])
  const defaultItems = useMemo(() => createItemApi(client, defaultMocks), [client, defaultMocks])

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
