import { QueryClient } from '@tanstack/react-query'
import { act, fireEvent, renderHook, screen, waitFor } from '@testing-library/react'
import { useState, type ReactNode } from 'react'
import { expect, it } from 'vitest'
import { AuthContext, defaultAuthContext, type AuthContextValue } from '@/auth/useAuth'
import { deferred } from '@/test/deferred'
import { SessionData } from '../SessionData'
import { createMockItemApi } from '@/test/mocks/mockItemApi'
import { useUpdateAttackPath } from './attackPaths'

const signedIn: AuthContextValue = {
  ...defaultAuthContext,
  status: 'authenticated',
  accessToken: 'token',
}

it('does not restore an attack path when its save finishes after sign-out', async () => {
  const api = createMockItemApi()
  const path = await api.attackPaths.get('headlamp', 'ap-01')
  const response = deferred()
  let saving = false
  api.attackPaths.update = async () => {
    saving = true
    await response.promise
    return { ...path, title: 'Private saved path', version: 2 }
  }
  const queryClient = new QueryClient({ defaultOptions: { queries: { retry: false } } })
  const pathKey = ['projects', 'headlamp', 'attack-paths', path.id]
  queryClient.setQueryData(pathKey, path)

  function Session({ children }: { children: ReactNode }) {
    const [auth, setAuth] = useState(signedIn)
    return (
        <AuthContext.Provider value={auth}>
          <button type="button" onClick={() => setAuth({ ...defaultAuthContext, status: 'unauthenticated' })}>
            End session
          </button>
          <SessionData key={auth.status} api={api} createQueryClient={() => auth === signedIn ? queryClient : new QueryClient()}>{children}</SessionData>
        </AuthContext.Provider>
    )
  }

  const { result } = renderHook(() => useUpdateAttackPath('headlamp', path.id, 1), { wrapper: Session })
  act(() => result.current.mutate({ title: 'Private saved path' }))
  await waitFor(() => expect(saving).toBe(true))
  fireEvent.click(screen.getByRole('button', { name: 'End session' }))
  expect(queryClient.getQueryData(pathKey)).toBeUndefined()

  await act(async () => { response.release() })

  expect(queryClient.getQueryData(pathKey)).toBeUndefined()
})
