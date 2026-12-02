import { useState } from 'react'
import { useQuery, useQueryClient } from '@tanstack/react-query'
import { useAuth } from '@/auth/useAuth'
import { useApi } from '../ApiProvider'
import { ApiError } from '../errors'
import { listAssignableGroups, projectMembers, type Member } from '../projectMembers'
import { projectKeys } from './projects'
import { sessionOf, useSessionMutation } from './session'

export function useAssignableGroups(enabled: boolean) {
  const { client } = useApi()
  const { user } = useAuth()
  return useQuery({
    queryKey: ['assignable-groups', user?.sub],
    queryFn: () => listAssignableGroups(client),
    enabled,
  })
}

export function useProjectMembers(projectId: string, owner: boolean, setCheckingRemoval: (value: boolean) => void) {
  const { user } = useAuth()
  const { client } = useApi()
  const api = projectMembers(client, projectId)
  const cache = useQueryClient()
  const queryKey = ['project-members', user?.sub, projectId]
  const identity = useQuery({
    queryKey: ['membership-current-user', user?.sub],
    queryFn: api.currentUser,
    enabled: !!user && !user.id && !owner,
  })
  const userId = user?.id ?? identity.data?.id
  const list = useQuery({ queryKey, queryFn: api.list })
  const detailsKey = projectKeys.project(projectId)
  const [savedRefreshError, setSavedRefreshError] = useState<Error | null>(null)
  async function refresh() {
    const session = sessionOf(cache)
    await Promise.all([
      cache.invalidateQueries({ queryKey }),
      cache.invalidateQueries({ queryKey: detailsKey }),
      cache.invalidateQueries({ queryKey: projectKeys.list }),
    ])
    if (session !== sessionOf(cache)) return false
    setSavedRefreshError(cache.getQueryState(queryKey)?.error ?? null)
    return true
  }
  const add = useSessionMutation({
    mutationFn: api.add,
    onSuccess: refresh,
  })
  const write = useSessionMutation({
    mutationFn: ({ member, role }: { member: Member; role?: Member['role'] }) =>
      role === undefined ? api.remove(member) : api.update(member, role),
    onSuccess: async (_, { role }) => {
      if (role === undefined) setCheckingRemoval(true)
      const current = await refresh()
      if (current && role === undefined && !cache.getQueryState(detailsKey)?.error && !cache.getQueryState(queryKey)?.error) {
        setCheckingRemoval(false)
      }
    },
    onError: async (error) => {
      if (error instanceof ApiError && error.status === 412) await list.refetch()
    },
  })
  return { add, write, list, identity, userId, savedRefreshError }
}
