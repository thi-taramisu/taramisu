import {
  useMutation,
  useQueryClient,
  type DefaultError,
  type QueryClient,
  type UseMutationOptions,
  type UseMutationResult,
} from '@tanstack/react-query'
import { useEffect, useRef } from 'react'
import { useAuth } from '@/auth/useAuth'

/** Counts the ended sessions per query client, so a mutation can tell whether its session still lasts. */
const endedSessions = new WeakMap<QueryClient, number>()
export const sessionOf = (queryClient: QueryClient) => endedSessions.get(queryClient) ?? 0

/**
 * Signed out, or signed in as someone else: the cached data of the last session (projects, their content, search
 * results) is not shown. All tabs share one login, so a tab that missed the sign-out in between (asleep, or in the
 * back/forward cache) may see the next user's login straight away.
 */
export function useResetQueriesOnSignOut() {
  const { status, user } = useAuth()
  const queryClient = useQueryClient()
  const subject = user?.sub
  const previous = useRef({ status, subject })

  useEffect(() => {
    const before = previous.current
    previous.current = { status, subject }
    // Signed in, in this tab or another: what failed for want of a login loads again.
    if (before.status === 'unauthenticated' && status === 'authenticated') {
      void queryClient.invalidateQueries()
      return
    }
    const ended = before.status === 'authenticated' && (status === 'unauthenticated' || subject !== before.subject)
    if (!ended) return
    // Counted first, so mutations of the ended session no longer write into the cache (see `useSessionMutation`).
    endedSessions.set(queryClient, sessionOf(queryClient) + 1)
    // Cancelled first, so a request of the ended session cannot fill the cache again.
    void queryClient.cancelQueries()
    void queryClient.resetQueries()
  }, [queryClient, status, subject])
}

/** What `useSessionMutation` keeps of a mutation: its session and what the caller's `onMutate` returned. */
interface SessionMutation<TOnMutateResult> {
  session: number
  result: TOnMutateResult
}

/**
 * `useMutation` whose callbacks only run while the session it started in lasts. The callbacks write the
 * response into the cache (or undo optimistic changes), so after sign-out they would show the ended
 * session's data again. The request itself and the returned promise are unchanged.
 */
export function useSessionMutation<TData = unknown, TError = DefaultError, TVariables = void, TOnMutateResult = unknown>({
  onMutate,
  onSuccess,
  onError,
  onSettled,
  ...options
}: UseMutationOptions<TData, TError, TVariables, TOnMutateResult>): UseMutationResult<TData, TError, TVariables, TOnMutateResult> {
  const queryClient = useQueryClient()
  // Without a result, `onMutate` itself failed, before anything could change sessions.
  const lasts = (mutation: SessionMutation<TOnMutateResult> | undefined) => mutation === undefined || mutation.session === sessionOf(queryClient)

  const result = useMutation<TData, TError, TVariables, SessionMutation<TOnMutateResult>>({
    ...options,
    onMutate: async (variables, context) => ({
      session: sessionOf(queryClient),
      result: (await onMutate?.(variables, context)) as TOnMutateResult,
    }),
    onSuccess: (data, variables, mutation, context) =>
      lasts(mutation) ? onSuccess?.(data, variables, mutation.result, context) : undefined,
    onError: (error, variables, mutation, context) =>
      lasts(mutation) ? onError?.(error, variables, mutation?.result, context) : undefined,
    onSettled: (data, error, variables, mutation, context) =>
      lasts(mutation) ? onSettled?.(data, error, variables, mutation?.result, context) : undefined,
  })
  // Callers only see the result of their own `onMutate`, not the session around it.
  return result as unknown as UseMutationResult<TData, TError, TVariables, TOnMutateResult>
}
