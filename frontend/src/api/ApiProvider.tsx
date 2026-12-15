import { createMockAttachments } from './mocks/mockAttachments'
import type { AttachmentService } from './models/attachment'
import { createContext, useContext, useMemo, type ReactNode } from 'react'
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
  attachments: AttachmentService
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
  const { getAccessToken, recoverSession, status } = useAuth()
  const queryClient = useQueryClient()
  // Created once, so the mocked parts of the projects survive a new client.
  const defaultAttachments = useMemo(() => createMockAttachments(), [])
  const defaultMocks = useMemo(() => createMockItemApi(createExampleProjectApi()), [])
  const projectMocks = useMemo(
    () => ({ extras: createMockProjectExtras(), example: defaultMocks.projects }),
    [defaultMocks],
  )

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
      attachments: api?.attachments ?? defaultAttachments,
      projects,
      search,
      items: api?.items ?? defaultItems.items,
      content: api?.content ?? defaultItems.content,
      assets: api?.assets ?? defaultItems.assets,
      damageScenarios: api?.damageScenarios ?? defaultItems.damageScenarios,
      threatScenarios: api?.threatScenarios ?? defaultItems.threatScenarios,
      attackPaths: api?.attackPaths ?? defaultItems.attackPaths,
    }),
    [api?.attachments, defaultAttachments, api?.assets, api?.attackPaths, api?.content, api?.damageScenarios, api?.items, api?.threatScenarios, client, defaultItems, projects, search],
  )

  return <ApiContext.Provider value={value}>{children}</ApiContext.Provider>
}

// eslint-disable-next-line react/only-export-components
export function useApi() {
  const api = useContext(ApiContext)
  if (!api) throw new Error('useApi must be used inside <ApiProvider>')
  return api
}
