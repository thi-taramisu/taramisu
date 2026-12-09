import { QueryClient, QueryClientProvider } from '@tanstack/react-query'
import { act, fireEvent, renderHook, screen, waitFor } from '@testing-library/react'
import { useState, type ReactNode } from 'react'
import { expect, it } from 'vitest'
import { AuthContext, defaultAuthContext, type AuthContextValue } from '@/auth/useAuth'
import { deferred } from '@/test/deferred'
import { ApiProvider } from '../ApiProvider'
import { createMockItemApi } from '../mocks/mockItemApi'
import { useUpdateAttackPath } from './attackPaths'
import { useResetQueriesOnSignOut } from './session'

const signedIn: AuthContextValue = {
  ...defaultAuthContext,
  status: 'authenticated',
  accessToken: 'token',
}

function ResetSession() {
  useResetQueriesOnSignOut()
  return null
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
      <QueryClientProvider client={queryClient}>
        <AuthContext.Provider value={auth}>
          <button type="button" onClick={() => setAuth({ ...defaultAuthContext, status: 'unauthenticated' })}>
            End session
          </button>
          <ResetSession />
          <ApiProvider api={api}>{children}</ApiProvider>
        </AuthContext.Provider>
      </QueryClientProvider>
    )
  }

  const { result } = renderHook(() => useUpdateAttackPath('headlamp', path.id, 1), { wrapper: Session })
  act(() => result.current.mutate({ title: 'Private saved path' }))
  await waitFor(() => expect(saving).toBe(true))
  fireEvent.click(screen.getByRole('button', { name: 'End session' }))
  expect(queryClient.getQueryData(pathKey)).toBeUndefined()

  await act(async () => { response.release() })
  await waitFor(() => expect(result.current.isSuccess).toBe(true))

  expect(queryClient.getQueryData(pathKey)).toBeUndefined()
})
