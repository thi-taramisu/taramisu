import { useQuery, useQueryClient } from '@tanstack/react-query'
import { useApi } from '../ApiProvider'
import type { EntityType } from '../models/tree'
import { useSessionMutation } from './session'

/** An element below an item, as the tree knows it: by type and item, but without its version. */
export interface ElementRef {
  type: Exclude<EntityType, 'items'>
  id: string
  itemId: string
}

/**
 * The version of an element that is about to be deleted from the tree, with the name it has in that version. It is
 * loaded once when the confirmation opens and kept outside the project's queries, so a refresh meanwhile does not change
 * the version that is deleted; only the user loads it again, after a version conflict.
 */
export function useElementVersion(projectId: string, { type, id, itemId }: ElementRef) {
  const api = useApi()
  return useQuery({
    queryKey: ['element-version', projectId, type, id],
    queryFn: async () => {
      const load = {
        assets: () => api.assets.get(projectId, id),
        'damage-scenarios': () => api.damageScenarios.get(projectId, id, itemId),
        'threat-scenarios': () => api.threatScenarios.get(projectId, id),
        'attack-paths': () => api.attackPaths.get(projectId, id),
      }
      // The version can be undefined for example records.
      const element = await load[type]()
      return { version: element.version, code: element.code, name: 'name' in element ? element.name : element.title }
    },
    staleTime: Infinity,
    gcTime: 0,
  })
}

/**
 * Deletes an element of any type below an item. Its own queries are left out of the refresh: refetching them would
 * end in a 404 while its page is still mounted.
 */
export function useDeleteElement(projectId: string, { type, id, itemId }: ElementRef) {
  const api = useApi()
  const queryClient = useQueryClient()
  return useSessionMutation({
    mutationFn: (version?: number) => {
      const remove = {
        assets: () => api.assets.delete(projectId, id, version),
        'damage-scenarios': () => api.damageScenarios.delete(projectId, id, version, itemId),
        'threat-scenarios': () => api.threatScenarios.delete(projectId, id, version),
        'attack-paths': () => api.attackPaths.delete(projectId, id, version),
      }
      return remove[type]()
    },
    onSuccess: async () => {
      const own = ['projects', projectId, type, id]
      await queryClient.cancelQueries({ queryKey: own })
      void queryClient.invalidateQueries({ queryKey: ['search'] })
      return queryClient.invalidateQueries({
        queryKey: ['projects', projectId],
        predicate: (query) => !own.every((part, index) => query.queryKey[index] === part),
      })
    },
  })
}
