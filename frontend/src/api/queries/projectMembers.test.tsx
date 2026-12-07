import { QueryClient } from '@tanstack/react-query'
import { act, renderHook } from '@testing-library/react'
import type { PropsWithChildren } from 'react'
import { expect, it, vi } from 'vitest'
import { AuthContext, defaultAuthContext, type AuthContextValue } from '@/auth/useAuth'
import { deferred } from '@/test/deferred'
import { SessionData } from '../SessionData'
import { createApiClient } from '../client'
import { useProjectMembers } from './projectMembers'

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
  const auth: AuthContextValue = { ...defaultAuthContext, status: 'authenticated', user: { sub: 'owner', name: 'Owner', email: 'owner@example.test' } }
  function wrapper({ children }: PropsWithChildren) {
    return <AuthContext.Provider value={auth}>
      <SessionData api={{ client }} createQueryClient={() => cache}>{children}</SessionData>
    </AuthContext.Provider>
  }
  const { result, unmount } = renderHook(() => useProjectMembers('project'), { wrapper })
  const pending = result.current.write.mutateAsync({ member: {
    id: 'assignment', type: 'user', role: 'VIEWER', assigned_at: '2026-01-01', version: 1,
  } })
  await started.promise
  unmount()
  await act(async () => { finish.release(); await pending })
  expect(invalidate).toHaveBeenCalledTimes(phase === 'refresh' ? 3 : 0)
})
