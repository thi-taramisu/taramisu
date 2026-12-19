import { useQuery, useQueryClient } from '@tanstack/react-query'
import { useApi } from '../ApiProvider'
import { linkOnce } from './linkOnce'
import { useSessionMutation } from './session'
import type { AttackFeasibilityRatingBody, AttackPathBody, PatchAttackPathBody } from '../models/attackPath'
import type { TreeNode } from '../models/tree'

const key = (projectId: string, id: string) => ['projects', projectId, 'attack-paths', id] as const

function useSaved(projectId: string, queryKey: readonly string[]) {
  const client = useQueryClient()
  return (saved: unknown) => {
    client.setQueryData(queryKey, saved)
    void client.invalidateQueries({ queryKey: ['projects', projectId] })
    void client.invalidateQueries({ queryKey: ['search'] })
  }
}

export function useAttackPath(projectId: string, id: string) {
  const api = useApi()
  return useQuery({ queryKey: key(projectId, id), queryFn: () => api.attackPaths.get(projectId, id) })
}

/** Refreshes the views after a failure too: without its links the new attack path is deleted again, which can fail. */
export function useCreateAttackPath(projectId: string) {
  const api = useApi()
  const client = useQueryClient()
  const invalidate = () => {
    void client.invalidateQueries({ queryKey: ['projects', projectId] })
    void client.invalidateQueries({ queryKey: ['search'] })
  }
  return useSessionMutation({
    mutationFn: (body: AttackPathBody) => api.attackPaths.create(projectId, body),
    onSuccess: (path) => {
      client.setQueryData(key(projectId, path.id), path)
      invalidate()
    },
    onError: invalidate,
  })
}

export function useUpdateAttackPath(projectId: string, id: string, version?: number) {
  const api = useApi()
  const saved = useSaved(projectId, key(projectId, id))
  return useSessionMutation({ mutationFn: (body: PatchAttackPathBody) => api.attackPaths.update(projectId, id, body, version), onSuccess: saved })
}

export function useAttackPathRating(projectId: string, id: string) {
  const api = useApi()
  return useQuery({ queryKey: [...key(projectId, id), 'rating'], queryFn: () => api.attackPaths.rating(projectId, id) })
}

export function useUpdateAttackPathRating(projectId: string, id: string, version?: number) {
  const api = useApi()
  const saved = useSaved(projectId, [...key(projectId, id), 'rating'])
  return useSessionMutation({ mutationFn: (body: AttackFeasibilityRatingBody) => api.attackPaths.updateRating(projectId, id, body, version), onSuccess: saved })
}

export function useDeleteAttackPathRating(projectId: string, id: string, version?: number) {
  const api = useApi()
  const saved = useSaved(projectId, [...key(projectId, id), 'rating'])
  return useSessionMutation({ mutationFn: () => api.attackPaths.deleteRating(projectId, id, version), onSuccess: () => saved(null) })
}

export function useDeleteAttackPath(projectId: string, id: string, version?: number) {
  const api = useApi()
  const client = useQueryClient()
  return useSessionMutation({
    mutationFn: () => api.attackPaths.delete(projectId, id, version),
    onSuccess: async () => {
      // An attack path without a threat scenario is listed in the "Unassigned" section of its item.
      const prune = (nodes: TreeNode[]): TreeNode[] => nodes.filter((node) => node.type !== 'attack-paths' || node.id !== id)
        .map((node) => ({
          ...node,
          ...(node.children && { children: prune(node.children) }),
          ...(node.unassigned && { unassigned: prune(node.unassigned) }),
        }))
      client.setQueryData<TreeNode[]>(['projects', projectId, 'tree'], (tree) => tree && prune(tree))
      // Cancel this page's reads before navigating away; a late response must not restore a deleted record.
      await client.cancelQueries({ queryKey: key(projectId, id) })
      client.removeQueries({ queryKey: key(projectId, id) })
      void client.invalidateQueries({ queryKey: ['projects', projectId], predicate: (query) => query.queryKey[2] !== 'attack-paths' })
      void client.invalidateQueries({ queryKey: ['search'] })
    },
  })
}

export function useAttackPathRelations(projectId: string, id: string) {
  const api = useApi()
  return useQuery({ queryKey: [...key(projectId, id), 'relations'], queryFn: () => api.attackPaths.relations(projectId, id) })
}

export function useSetAttackPathThreatLink(projectId: string, id: string) {
  const api = useApi()
  const client = useQueryClient()
  const saved = useSaved(projectId, [...key(projectId, id), 'relations'])
  return useSessionMutation({
    mutationFn: ({ id: threatId, linked }: { id: string; linked: boolean }) => linked
      ? linkOnce(
        () => api.attackPaths.linkThreatScenario(projectId, id, threatId),
        () => api.attackPaths.relations(projectId, id),
        (relations) => relations.threatScenarios.some((threat) => threat.id === threatId),
      )
      : api.attackPaths.unlinkThreatScenario(projectId, id, threatId),
    onSuccess: saved,
    // The link can be saved although reading the relations failed.
    onError: () => client.invalidateQueries({ queryKey: ['projects', projectId] }),
  })
}
