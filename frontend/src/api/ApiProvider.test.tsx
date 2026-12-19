import { QueryClient, QueryClientProvider } from '@tanstack/react-query'
import { renderHook } from '@testing-library/react'
import type { ReactNode } from 'react'
import { afterEach, expect, it, vi } from 'vitest'
import { AuthContext, type AuthContextValue } from '@/auth/useAuth'
import { ApiProvider, useApi } from './ApiProvider'

afterEach(() => {
  vi.restoreAllMocks()
  vi.unstubAllEnvs()
})

it('uses the backend project list without adding sample projects', async () => {
  vi.stubEnv('VITE_API_BASE_URL', 'http://api.test')
  const fetch = vi.spyOn(globalThis, 'fetch').mockResolvedValue(Response.json([]))
  const { result } = renderHook(() => useApi(), {
    wrapper: ({ children }: { children: ReactNode }) => (
      <QueryClientProvider client={new QueryClient()}><ApiProvider>{children}</ApiProvider></QueryClientProvider>
    ),
  })

  expect(await result.current.projects.list()).toEqual([])
  expect(fetch.mock.calls).toHaveLength(1)
})

it('uses the current access token without clearing project data on refresh', async () => {
  vi.stubEnv('VITE_API_BASE_URL', 'http://api.test')
  let status: AuthContextValue['status'] = 'authenticated'
  let accessToken = 'initial-token'
  const getAccessToken = async () => accessToken
  const queryClient = new QueryClient()
  const fetch = vi.spyOn(globalThis, 'fetch').mockImplementation(async (request) => {
    expect(request).toBeInstanceOf(Request)
    expect((request as Request).headers.get('Authorization')).toBe(`Bearer ${accessToken}`)
    return Response.json([])
  })

  function Wrapper({ children }: { children: ReactNode }) {
    const auth: AuthContextValue = {
      dataSession: 0,
      status,
      user: { sub: 'user-1', name: 'User', email: 'user@test' },
      accessToken,
      getAccessToken,
      signIn: async () => {},
      signOut: async () => {},
      completeCallback: async () => '/',
      recoverSession: async () => false,
    }
    return (
      <AuthContext.Provider value={auth}>
        <QueryClientProvider client={queryClient}><ApiProvider>{children}</ApiProvider></QueryClientProvider>
      </AuthContext.Provider>
    )
  }

  const { result, rerender } = renderHook(() => useApi(), { wrapper: Wrapper })
  await result.current.projects.list()
  const privateProject = ['projects', 'private', 'details']
  queryClient.setQueryData(privateProject, { name: 'Private project' })
  status = 'refreshing'
  rerender()
  expect(queryClient.getQueryData(privateProject)).toEqual({ name: 'Private project' })
  status = 'authenticated'
  accessToken = 'refreshed-token'
  rerender()
  await result.current.projects.list()
  expect(fetch).toHaveBeenCalledTimes(2)
  expect(queryClient.getQueryData(privateProject)).toEqual({ name: 'Private project' })
})
