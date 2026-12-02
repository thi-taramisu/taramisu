import { QueryClient, QueryClientProvider } from '@tanstack/react-query'
import { act, renderHook } from '@testing-library/react'
import type { PropsWithChildren } from 'react'
import { expect, it, vi } from 'vitest'
import { AuthContext, defaultAuthContext, type AuthContextValue } from '@/auth/useAuth'
import { deferred } from '@/test/deferred'
import { ApiProvider } from '../ApiProvider'
import { createApiClient } from '../client'
import { useProjectMembers } from './projectMembers'
import { useResetQueriesOnSignOut } from './session'

it.each(['DELETE', 'refresh'])('ignores a removal continuation after signing out during %s', async (phase) => {
  const started = deferred()
  const finish = deferred()
  const client = createApiClient({ baseUrl: 'http://api.test' })
  client.use({ async onRequest({ request }) {
    if (request.method !== 'DELETE') return Response.json([])
    if (phase === 'DELETE') {
      started.release()
      await finish.promise
    }
    return new Response(null, { status: 204 })
  } })
  const cache = new QueryClient()
  const invalidate = vi.spyOn(cache, 'invalidateQueries')
  if (phase === 'refresh') invalidate.mockImplementationOnce(async () => {
    started.release()
    await finish.promise
  })
  const checkRemoval = vi.fn<(checking: boolean) => void>()
  let auth: AuthContextValue = { ...defaultAuthContext, status: 'authenticated', user: { sub: 'owner', name: 'Owner', email: 'owner@example.test' } }
  function wrapper({ children }: PropsWithChildren) {
    return <QueryClientProvider client={cache}><AuthContext.Provider value={auth}>
      <ApiProvider api={{ client }}>{children}</ApiProvider>
    </AuthContext.Provider></QueryClientProvider>
  }
  const { result, rerender } = renderHook(() => {
    useResetQueriesOnSignOut()
    return useProjectMembers('project', true, checkRemoval)
  }, { wrapper })
  const pending = result.current.write.mutateAsync({ member: {
    id: 'assignment', type: 'user', role: 'VIEWER', assigned_at: '2026-01-01', version: 1,
  } })
  await started.promise
  auth = defaultAuthContext
  rerender()
  await act(async () => { finish.release(); await pending })
  expect(checkRemoval.mock.calls).toEqual(phase === 'refresh' ? [[true]] : [])
  expect(invalidate).toHaveBeenCalledTimes(phase === 'refresh' ? 3 : 0)
})
