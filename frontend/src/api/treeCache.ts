import type { QueryClient } from '@tanstack/react-query'
import type { ApiClient } from './client'

/** Loads a part of an item's tree once for all that ask for it at the same time, e.g. its linked and unassigned elements. */
export type LoadTreePart = <T>(projectId: string, itemId: string, part: string, load: () => Promise<T>) => Promise<T>

/**
 * Shares the loads through the query cache, so the invalidations of the project reach them. `fetchQuery` also joins a
 * load that is still running, which can have read the links before a change that was saved meanwhile. So the key counts
 * the writes of the client, and whatever asks after a write gets a load of its own.
 */
export function createTreeCache(client: ApiClient, queryClient: QueryClient): LoadTreePart {
  let writes = 0
  const count = ({ request }: { request: Request }) => {
    if (request.method !== 'GET') writes++
  }
  // Without a response it is unknown whether the change was saved, so that counts too.
  client.use({ onResponse: count, onError: count })
  return (projectId, itemId, part, load) => queryClient.fetchQuery({
    queryKey: ['projects', projectId, 'items', itemId, part, writes],
    queryFn: load,
    staleTime: 30_000,
  })
}
