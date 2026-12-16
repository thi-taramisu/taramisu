import type { QueryClient, QueryKey } from '@tanstack/react-query'

/** Key of everything below an item in one piece, for the views of the whole project. */
export const analysisKey = (projectId: string, itemId: string) => ['projects', projectId, 'items', itemId, 'analysis'] as const

const isAnalysis = ({ queryKey }: { queryKey: QueryKey }) => queryKey[2] === 'items' && queryKey[4] === 'analysis'

/**
 * Refreshes everything below a project, except the queries whose key starts with `left`. Does not wait for the analyses:
 * they take many requests, and a change made in the tree of the project page would only be confirmed once all are loaded.
 */
export function refreshProject(queryClient: QueryClient, projectId: string, left?: QueryKey) {
  const isLeft = ({ queryKey }: { queryKey: QueryKey }) => Boolean(left?.every((part, index) => queryKey[index] === part))
  void queryClient.invalidateQueries({ queryKey: ['projects', projectId], predicate: isAnalysis })
  return queryClient.invalidateQueries({ queryKey: ['projects', projectId], predicate: (query) => !isAnalysis(query) && !isLeft(query) })
}
