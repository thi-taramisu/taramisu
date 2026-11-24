import { StrictMode } from 'react'
import { act, render, screen, waitFor } from '@testing-library/react'
import { MemoryRouter, Route, Routes, useLocation } from 'react-router-dom'
import { afterEach, describe, expect, it, vi } from 'vitest'
import { AuthProvider, type AuthProviderProps } from './AuthContext'
import { RequireSession } from './RequireSession'
import { ApiProvider, useApi } from '@/api/ApiProvider'
import { AuthCallbackPage } from '@/pages/AuthCallbackPage'
import { renderApp } from '@/test/renderApp'
import { buildAuthorizationUrl } from './oidc'
import { useAuth } from './useAuth'

const path = '/projects/headlamp/items/i-01?view=graph&graphMode=minimal'
const tokens = { accessToken: 'test-session', refreshToken: null, idToken: null, expiresAt: Date.now() + 600_000 }

afterEach(() => { sessionStorage.clear(); vi.restoreAllMocks(); vi.unstubAllEnvs(); vi.useRealTimers() })

function ProtectedPage() {
  const { client } = useApi()
  const { signOut } = useAuth()
  const location = useLocation()
  return <>
    <h1>Protected page</h1>
    <output>{location.pathname + location.search}</output>
    <button onClick={() => void client.GET('/api/v1/me')}>Load user</button>
    <button onClick={() => void signOut()}>Sign out</button>
  </>
}

function renderGuard(auth: Omit<AuthProviderProps, 'children'>, initialPath = path) {
  vi.stubEnv('VITE_API_BASE_URL', 'http://api.test')
  return render(<StrictMode><MemoryRouter initialEntries={[initialPath]}>
    <AuthProvider {...auth}><ApiProvider><Routes>
      <Route element={<RequireSession />}><Route path="/projects/*" element={<ProtectedPage />} /></Route>
      <Route path="/auth/callback" element={<AuthCallbackPage />} />
    </Routes></ApiProvider></AuthProvider>
  </MemoryRouter></StrictMode>)
}

describe('application session guard', () => {
  it.each(['/', '/projects', '/projects/headlamp/settings?tab=general', path])(
    'redirects %s without mounting application pages', async (requested) => {
      const onNavigateExternal = vi.fn<(url: string) => void>()
      renderApp(requested, undefined, undefined, { initialTokens: null, onNavigateExternal })
      expect(screen.getByText('Redirecting to sign in…')).toHaveAttribute('role', 'status')
      expect(screen.queryByRole('banner')).not.toBeInTheDocument()
      await waitFor(() => expect(onNavigateExternal).toHaveBeenCalledOnce())
      expect(JSON.parse(sessionStorage.getItem('taramisu.oidc.pkce')!).returnTo).toBe(requested)
    },
  )

  it('preserves root query parameters after returning from sign-in', async () => {
    const authUrl = new URL(await buildAuthorizationUrl('/?source=bookmark'))
    vi.stubEnv('VITE_API_BASE_URL', 'http://api.test')
    vi.spyOn(globalThis, 'fetch').mockResolvedValue(new Response(JSON.stringify({ id: 'user', subject: 'user' }), { status: 200 }))
    renderApp(`/auth/callback?code=ok&state=${authUrl.searchParams.get('state')}`, undefined, undefined, {
      initialTokens: null,
      fetchImpl: vi.fn<typeof fetch>().mockResolvedValue(new Response(JSON.stringify({ access_token: 'token', expires_in: 600 }), { status: 200 })),
    })
    await waitFor(() => expect(screen.getByTestId('location')).toHaveTextContent('/projects?source=bookmark'))
  })

  it('starts only one handshake under StrictMode', async () => {
    const onNavigateExternal = vi.fn<(url: string) => void>()
    renderGuard({ initialTokens: null, onNavigateExternal })
    await waitFor(() => expect(onNavigateExternal).toHaveBeenCalledOnce())
    expect(screen.queryByText('Protected page')).not.toBeInTheDocument()
  })

  it.each(['/missing', '/projects/headlamp/not-a-route', '/design-system/colors', '/design-system/colors/ocean', '/design-sheet.html'])('keeps %s public', async (requested) => {
    const onNavigateExternal = vi.fn<(url: string) => void>()
    renderApp(requested, undefined, undefined, { initialTokens: null, onNavigateExternal })
    await screen.findByRole('heading', { level: 1 })
    expect(screen.queryByText('Redirecting to sign in…')).not.toBeInTheDocument()
    expect(onNavigateExternal).not.toHaveBeenCalled()
  })

  it('keeps callback failures public without automatically retrying', async () => {
    const onNavigateExternal = vi.fn<(url: string) => void>()
    renderApp('/auth/callback?error=access_denied', undefined, undefined, { initialTokens: null, onNavigateExternal })
    expect(await screen.findByRole('alert')).toHaveTextContent('Authentication failed')
    expect(onNavigateExternal).not.toHaveBeenCalled()
  })

  it('shows a sign-in startup error without retrying or exposing the page', async () => {
    const onNavigateExternal = vi.fn<(url: string) => void>(() => { throw new Error('Navigation failed') })
    renderGuard({ initialTokens: null, onNavigateExternal })
    expect(await screen.findByRole('alert')).toHaveTextContent('Authentication failed')
    expect(onNavigateExternal).toHaveBeenCalledOnce()
    expect(screen.queryByText('Protected page')).not.toBeInTheDocument()
  })

  it.each([200, 401])('handles a callback whose API session check returns %s', async (status) => {
    const authUrl = new URL(await buildAuthorizationUrl(path))
    const onNavigateExternal = vi.fn<(url: string) => void>()
    vi.spyOn(globalThis, 'fetch').mockResolvedValue(new Response(JSON.stringify({ id: 'user', subject: 'user', name: 'User', email: '' }), { status }))
    renderGuard({ initialTokens: null, onNavigateExternal, fetchImpl: vi.fn<typeof fetch>().mockResolvedValue(new Response(JSON.stringify({ access_token: 'token', expires_in: 600 }), { status: 200 })) }, `/auth/callback?code=ok&state=${authUrl.searchParams.get('state')}`)
    if (status === 200) {
      await screen.findByText('Protected page')
      await screen.findByText(path)
    } else {
      await screen.findByRole('alert')
    }
    expect(onNavigateExternal).not.toHaveBeenCalled()
  })

  it.each(['provider', 'token', 'profile'])('preserves the requested URL when retrying a %s failure', async (failure) => {
    const authUrl = new URL(await buildAuthorizationUrl(path))
    const onNavigateExternal = vi.fn<(url: string) => void>()
    vi.spyOn(globalThis, 'fetch').mockResolvedValue(new Response(null, { status: 401 }))
    const fetchImpl = vi.fn<typeof fetch>().mockResolvedValue(new Response(
      JSON.stringify({ access_token: 'token', expires_in: 600 }),
      { status: failure === 'token' ? 400 : 200 },
    ))
    const query = failure === 'provider' ? 'error=access_denied' : `code=ok&state=${authUrl.searchParams.get('state')}`
    renderGuard({ initialTokens: null, onNavigateExternal, fetchImpl }, `/auth/callback?${query}`)
    await screen.findByRole('alert')
    await act(async () => { screen.getByText('Try again').click() })
    await waitFor(() => expect(onNavigateExternal).toHaveBeenCalledOnce())
    expect(JSON.parse(sessionStorage.getItem('taramisu.oidc.pkce')!).returnTo).toBe(path)
  })

  it.each([
    { profileStatus: 200, replaceSession: false },
    { profileStatus: 200, replaceSession: true },
    { profileStatus: 401, replaceSession: true },
    { profileStatus: 401, replaceSession: false },
  ])('handles a callback profile response after restoration ($profileStatus, $replaceSession)', async ({ profileStatus, replaceSession }) => {
    const authUrl = new URL(await buildAuthorizationUrl(path))
    let finishProfile!: (response: Response) => void
    const profile = new Promise<Response>((resolve) => { finishProfile = resolve })
    const profileFetch = vi.spyOn(globalThis, 'fetch').mockReturnValue(profile)
    const onNavigateExternal = vi.fn<(url: string) => void>()
    renderGuard({ initialTokens: null, onNavigateExternal,
      fetchImpl: vi.fn<typeof fetch>().mockResolvedValue(new Response(JSON.stringify({ access_token: 'callback-token', expires_in: 600 }), { status: 200 })),
    }, `/auth/callback?code=ok&state=${authUrl.searchParams.get('state')}`)
    await waitFor(() => expect(profileFetch).toHaveBeenCalledOnce())
    if (replaceSession) sessionStorage.setItem('taramisu.oidc.session', JSON.stringify({ tokens, userId: 'replacement-user' }))
    await act(async () => { window.dispatchEvent(new PageTransitionEvent('pageshow', { persisted: true })) })
    await act(async () => { finishProfile(new Response(JSON.stringify({ id: 'old-user', subject: 'old-user' }), { status: profileStatus })) })
    const rejected = profileStatus === 401 && !replaceSession
    await screen.findByRole(rejected ? 'alert' : 'heading', { name: rejected ? undefined : 'Protected page' })
    expect(screen.queryByText('Protected page') !== null).toBe(!rejected)
    expect(onNavigateExternal).not.toHaveBeenCalled()
    const stored = JSON.parse(sessionStorage.getItem('taramisu.oidc.session') ?? 'null')
    expect(stored?.tokens.accessToken).toBe(rejected ? undefined : replaceSession ? tokens.accessToken : 'callback-token')
    expect(screen.queryByText(path) !== null).toBe(!rejected)
  })

  it('redirects with the current URL after an API 401 clears the session', async () => {
    const onNavigateExternal = vi.fn<(url: string) => void>()
    vi.spyOn(globalThis, 'fetch').mockResolvedValue(new Response(null, { status: 401 }))
    renderGuard({ initialTokens: tokens, onNavigateExternal })
    await act(async () => { screen.getByText('Load user').click() })
    await waitFor(() => expect(onNavigateExternal).toHaveBeenCalledOnce())
    expect(screen.queryByText('Protected page')).not.toBeInTheDocument()
    expect(JSON.parse(sessionStorage.getItem('taramisu.oidc.pkce')!).returnTo).toBe(path)
  })

  it('redirects after a failed token refresh', async () => {
    const onNavigateExternal = vi.fn<(url: string) => void>()
    renderGuard({ initialTokens: { ...tokens, refreshToken: 'refresh', expiresAt: Date.now() + 60_010 }, onNavigateExternal, fetchImpl: vi.fn<typeof fetch>().mockRejectedValue(new Error('Offline')) })
    await waitFor(() => expect(onNavigateExternal).toHaveBeenCalledOnce())
    expect(screen.queryByText('Protected page')).not.toBeInTheDocument()
    expect(JSON.parse(sessionStorage.getItem('taramisu.oidc.pkce')!).returnTo).toBe(path)
  })

  it.each([200, 400])('waits for an expired stored session to refresh before mounting content (%s)', async (status) => {
    sessionStorage.setItem('taramisu.oidc.session', JSON.stringify({
      tokens: { ...tokens, refreshToken: 'refresh', expiresAt: Date.now() - 1000 },
    }))
    let finishRefresh!: (response: Response) => void
    const refresh = new Promise<Response>((resolve) => { finishRefresh = resolve })
    const fetchImpl = vi.fn<typeof fetch>((url) => String(url).includes('/token/')
      ? refresh : Promise.resolve(new Response(null, { status: 200 })))
    const onNavigateExternal = vi.fn<(url: string) => void>()
    renderGuard({ fetchImpl, onNavigateExternal })
    expect(screen.queryByText('Protected page')).not.toBeInTheDocument()
    expect(screen.getByText('Restoring session…')).toHaveAttribute('role', 'status')
    await waitFor(() => expect(fetchImpl).toHaveBeenCalled())
    expect(onNavigateExternal).not.toHaveBeenCalled()
    await act(async () => { finishRefresh(new Response(JSON.stringify({ access_token: 'renewed', expires_in: 600 }), { status })) })
    await waitFor(() => expect(screen.queryByText('Restoring session…')).not.toBeInTheDocument())
    await waitFor(() => expect(onNavigateExternal).toHaveBeenCalledTimes(status === 200 ? 0 : 1))
    expect(screen.queryByText('Protected page') !== null).toBe(status === 200)
  })

  it.each([200, 400])('hides protected content if a pending refresh spans token expiry (%s)', async (status) => {
    vi.useFakeTimers()
    let finishRefresh!: (response: Response) => void
    const refresh = new Promise<Response>((resolve) => { finishRefresh = resolve })
    const fetchImpl = vi.fn<typeof fetch>((url) => String(url).includes('/token/')
      ? refresh : Promise.resolve(new Response(null, { status: 200 })))
    const onNavigateExternal = vi.fn<(url: string) => void>()
    renderGuard({ initialTokens: { ...tokens, refreshToken: 'refresh', expiresAt: Date.now() + 1000 }, fetchImpl, onNavigateExternal })
    await act(async () => { await vi.advanceTimersByTimeAsync(0) })
    expect(fetchImpl).toHaveBeenCalledOnce()
    expect(screen.getByText('Protected page')).toBeInTheDocument()
    await act(async () => { await vi.advanceTimersByTimeAsync(1001) })
    expect(screen.queryByText('Protected page')).not.toBeInTheDocument()
    expect(screen.getByText('Restoring session…')).toBeInTheDocument()
    expect(onNavigateExternal).not.toHaveBeenCalled()
    await act(async () => { finishRefresh(new Response(JSON.stringify({ access_token: 'renewed', expires_in: 600 }), { status })) })
    vi.useRealTimers()
    await waitFor(() => expect(onNavigateExternal).toHaveBeenCalledTimes(status === 200 ? 0 : 1))
    expect(screen.queryByText('Protected page') !== null).toBe(status === 200)
    expect(screen.queryByText('Restoring session…')).not.toBeInTheDocument()
  })

  it('redirects when an access token expires without a refresh token', async () => {
    const onNavigateExternal = vi.fn<(url: string) => void>()
    renderGuard({ initialTokens: { ...tokens, expiresAt: Date.now() + 25 }, onNavigateExternal })
    expect(screen.getByText('Protected page')).toBeInTheDocument()
    await waitFor(() => expect(onNavigateExternal).toHaveBeenCalledOnce())
    expect(screen.queryByText('Protected page')).not.toBeInTheDocument()
    expect(JSON.parse(sessionStorage.getItem('taramisu.oidc.pkce')!).returnTo).toBe(path)
  })

  it('ignores an old expiry timer before restoration effect cleanup', async () => {
    vi.useFakeTimers()
    sessionStorage.setItem('taramisu.oidc.session', JSON.stringify({ tokens: { ...tokens, expiresAt: Date.now() + 1000 } }))
    const onNavigateExternal = vi.fn<(url: string) => void>()
    renderGuard({ onNavigateExternal })
    const replacement = { ...tokens, accessToken: 'replacement-token', expiresAt: Date.now() + 600_000 }
    sessionStorage.setItem('taramisu.oidc.session', JSON.stringify({ tokens: replacement }))
    act(() => {
      window.dispatchEvent(new PageTransitionEvent('pageshow', { persisted: true }))
      // Run the cached document's timer before React can clean up its old effect.
      vi.advanceTimersByTime(1001)
    })
    expect(screen.getByText('Protected page')).toBeInTheDocument()
    expect(JSON.parse(sessionStorage.getItem('taramisu.oidc.session')!).tokens.accessToken).toBe('replacement-token')
    expect(onNavigateExternal).not.toHaveBeenCalled()
  })

  it('clears a cached authenticated document after another document signs out', async () => {
    sessionStorage.setItem('taramisu.oidc.session', JSON.stringify({ tokens }))
    const onNavigateExternal = vi.fn<(url: string) => void>()
    renderGuard({ onNavigateExternal })
    expect(screen.getByText('Protected page')).toBeInTheDocument()
    sessionStorage.removeItem('taramisu.oidc.session')
    await act(async () => { window.dispatchEvent(new PageTransitionEvent('pageshow', { persisted: true })) })
    expect(screen.queryByText('Protected page')).not.toBeInTheDocument()
    await waitFor(() => expect(onNavigateExternal).toHaveBeenCalledOnce())
    expect(JSON.parse(sessionStorage.getItem('taramisu.oidc.pkce')!).returnTo).toBe(path)
  })

  it('reuses a new stored session when restoring the pre-login document', async () => {
    const onNavigateExternal = vi.fn<(url: string) => void>()
    renderGuard({ onNavigateExternal })
    await waitFor(() => expect(onNavigateExternal).toHaveBeenCalledOnce())
    sessionStorage.setItem('taramisu.oidc.session', JSON.stringify({ tokens, userId: 'new-user' }))
    await act(async () => { window.dispatchEvent(new PageTransitionEvent('pageshow', { persisted: true })) })
    expect(await screen.findByText('Protected page')).toBeInTheDocument()
    expect(onNavigateExternal).toHaveBeenCalledOnce()
    expect(screen.getByText(path)).toBeInTheDocument()
  })

  it('restarts sign-in for the same URL after browser Back restores the page', async () => {
    const onNavigateExternal = vi.fn<(url: string) => void>()
    renderGuard({ initialTokens: null, onNavigateExternal })
    await waitFor(() => expect(onNavigateExternal).toHaveBeenCalledOnce())
    await act(async () => { window.dispatchEvent(new PageTransitionEvent('pageshow', { persisted: false })) })
    expect(onNavigateExternal).toHaveBeenCalledOnce()
    await act(async () => { window.dispatchEvent(new PageTransitionEvent('pageshow', { persisted: true })) })
    await waitFor(() => expect(onNavigateExternal).toHaveBeenCalledTimes(2))
    expect(onNavigateExternal.mock.calls[1][0]).toContain('/authorize/')
    expect(onNavigateExternal.mock.calls[1][0]).not.toBe(onNavigateExternal.mock.calls[0][0])
    expect(JSON.parse(sessionStorage.getItem('taramisu.oidc.pkce')!).returnTo).toBe(path)
  })

  it('shows sign-out progress and reauthenticates after a cached page restoration', async () => {
    const onNavigateExternal = vi.fn<(url: string) => void>()
    let finishRevocation!: (response: Response) => void
    const fetchImpl = vi.fn<typeof fetch>(() => new Promise((resolve) => { finishRevocation = resolve }))
    renderGuard({ initialTokens: { ...tokens, refreshToken: 'refresh' }, onNavigateExternal, fetchImpl })
    await act(async () => { screen.getByText('Sign out').click() })
    expect(screen.getByText('Signing out…')).toHaveAttribute('role', 'status')
    expect(screen.queryByText('Redirecting to sign in…')).not.toBeInTheDocument()
    expect(onNavigateExternal).not.toHaveBeenCalled()
    await act(async () => { finishRevocation(new Response(null, { status: 200 })) })
    expect(onNavigateExternal).toHaveBeenCalledOnce()
    expect(onNavigateExternal.mock.calls[0][0]).toContain('/end-session/')
    await act(async () => { window.dispatchEvent(new PageTransitionEvent('pageshow', { persisted: false })) })
    expect(onNavigateExternal).toHaveBeenCalledOnce()
    await act(async () => { window.dispatchEvent(new PageTransitionEvent('pageshow', { persisted: true })) })
    await waitFor(() => expect(onNavigateExternal).toHaveBeenCalledTimes(2))
    expect(onNavigateExternal.mock.calls[1][0]).toContain('/authorize/')
    expect(JSON.parse(sessionStorage.getItem('taramisu.oidc.pkce')!).returnTo).toBe(path)
  })

  it('does not race explicit sign-out with a new authorization redirect', async () => {
    const onNavigateExternal = vi.fn<(url: string) => void>()
    renderGuard({ initialTokens: tokens, onNavigateExternal })
    await act(async () => { screen.getByText('Sign out').click() })
    expect(onNavigateExternal).toHaveBeenCalledOnce()
    expect(onNavigateExternal.mock.calls[0][0]).toContain('/end-session/')
    expect(sessionStorage.getItem('taramisu.oidc.pkce')).toBeNull()
  })
})
