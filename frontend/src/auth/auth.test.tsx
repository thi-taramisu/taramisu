import { act, render, renderHook, screen, waitFor } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { http, HttpResponse } from 'msw'
import { setupServer } from 'msw/node'
import { MemoryRouter, Route, Routes } from 'react-router-dom'
import { afterAll, afterEach, beforeAll, describe, expect, it, vi } from 'vitest'
import { AppHeader } from '@/components/layout/AppHeader'
import { AuthCallbackPage } from '@/pages/AuthCallbackPage'
import { AuthProvider } from './AuthContext'
import { i18n } from '@/i18n'
import {
  buildAuthorizationUrl,
  exchangeAuthorizationCode,
  generateCodeChallenge,
  getOidcConfig,
  parseJwtClaims,
  refreshAccessToken,
  type OidcConfig,
} from './oidc'
import { useAuth } from './useAuth'
import { storeLogin } from '@/test/login'

function StatusProbe() {
  const { status } = useAuth()
  return <span>Status: {status}</span>
}

const server = setupServer()

beforeAll(() => server.listen({ onUnhandledFrame: 'error' }))
afterEach(() => {
  server.resetHandlers()
  sessionStorage.clear()
})
afterAll(() => server.close())

const testOidcConfig: OidcConfig = {
  authority: 'http://auth.test/auth/application/o/taramisu',
  clientId: 'taramisu',
  redirectUri: 'http://localhost/auth/callback',
  postLogoutRedirectUri: 'http://localhost/projects',
  authorizeEndpoint: 'http://auth.test/auth/application/o/authorize/',
  tokenEndpoint: 'http://auth.test/auth/application/o/token/',
  endSessionEndpoint: 'http://auth.test/auth/application/o/taramisu/end-session/',
  revocationEndpoint: 'http://auth.test/auth/application/o/revoke/',
  scopes: 'openid profile email offline_access',
}

function makeFakeJwt(claims: Record<string, unknown>): string {
  const header = btoa(JSON.stringify({ alg: 'RS256', typ: 'JWT' }))
  const payload = btoa(JSON.stringify(claims))
  return `${header}.${payload}.sig`
}

describe('OIDC + PKCE helpers', () => {
  it('derives default endpoints under /auth/', () => {
    const cfg = getOidcConfig()
    expect(cfg.clientId).toBe('taramisu')
    expect(cfg.authorizeEndpoint).toBe('/auth/application/o/authorize/')
    expect(cfg.tokenEndpoint).toBe('/auth/application/o/token/')
  })

  it('builds a PKCE S256 authorization URL and exchanges the authorization code', async () => {
    const authUrlString = await buildAuthorizationUrl('/projects/headlamp', testOidcConfig)
    const authUrl = new URL(authUrlString)

    expect(authUrl.origin + authUrl.pathname).toBe(testOidcConfig.authorizeEndpoint)
    expect(authUrl.searchParams.get('client_id')).toBe('taramisu')
    expect(authUrl.searchParams.get('response_type')).toBe('code')
    expect(authUrl.searchParams.get('code_challenge_method')).toBe('S256')
    const state = authUrl.searchParams.get('state')!
    const challenge = authUrl.searchParams.get('code_challenge')!
    expect(state.length).toBeGreaterThan(10)
    expect(challenge.length).toBeGreaterThan(20)

    let receivedVerifier = ''
    server.use(
      http.post(testOidcConfig.tokenEndpoint, async ({ request }) => {
        const form = new URLSearchParams(await request.text())
        receivedVerifier = form.get('code_verifier') ?? ''
        return HttpResponse.json({
          access_token: makeFakeJwt({
            sub: 'user-uuid-1',
            name: 'Ada Lovelace',
            email: 'ada@example.org',
          }),
          refresh_token: 'refresh-1',
          expires_in: 600,
        })
      }),
    )

    const callbackParams = new URLSearchParams({ code: 'auth-code-123', state })
    const { tokens, returnTo } = await exchangeAuthorizationCode(callbackParams, testOidcConfig)

    expect(returnTo).toBe('/projects/headlamp')
    expect(tokens.refreshToken).toBe('refresh-1')
    expect(await generateCodeChallenge(receivedVerifier)).toBe(challenge)
    expect(sessionStorage.getItem('taramisu.oidc.pkce')).toBeNull()
  })

  it('rejects OAuth error responses and state mismatches', async () => {
    await expect(
      exchangeAuthorizationCode(
        new URLSearchParams({ error: 'access_denied', error_description: 'User cancelled' }),
        testOidcConfig,
      ),
    ).rejects.toThrow('access_denied: User cancelled')

    await expect(
      exchangeAuthorizationCode(new URLSearchParams({ code: 'x' }), testOidcConfig),
    ).rejects.toThrow('Missing authorization code or state parameter')

    await buildAuthorizationUrl('/projects', testOidcConfig)
    await expect(
      exchangeAuthorizationCode(
        new URLSearchParams({ code: 'x', state: 'wrong-state' }),
        testOidcConfig,
      ),
    ).rejects.toThrow('Invalid OAuth state parameter')
  })

  it('refreshes access tokens and parses JWT claims', async () => {
    server.use(
      http.post(testOidcConfig.tokenEndpoint, () =>
        HttpResponse.json({
          access_token: makeFakeJwt({
            sub: 'user-uuid-2',
            name: 'Grace Hopper',
            email: 'grace@example.org',
            exp: 1900000000,
          }),
          expires_in: 600,
        }),
      ),
    )

    const refreshed = await refreshAccessToken('refresh-old', testOidcConfig)
    expect(refreshed.refreshToken).toBe('refresh-old')

    const claims = parseJwtClaims(refreshed.accessToken)
    expect(claims).toEqual({
      sub: 'user-uuid-2',
      name: 'Grace Hopper',
      email: 'grace@example.org',
      exp: 1900000000,
    })
    expect(parseJwtClaims('not-a-jwt')).toBeNull()
  })
})

describe('AuthProvider, AppHeader, and AuthCallbackPage', () => {
  it('signing in from the header returns to the page the user is on', async () => {
    const user = userEvent.setup()
    const navigateExternal = vi.fn<(url: string) => void>()
    window.history.replaceState({}, '', '/projects/p-1/items?view=graph#risk')
    render(
      <MemoryRouter>
        <AuthProvider config={testOidcConfig} onNavigateExternal={navigateExternal}>
          <AppHeader collapsed={false} onToggleSidebar={() => {}} />
        </AuthProvider>
      </MemoryRouter>,
    )

    await user.click(screen.getByRole('button', { name: 'Sign in' }))

    await waitFor(() => expect(navigateExternal).toHaveBeenCalledOnce())
    expect(JSON.parse(sessionStorage.getItem('taramisu.oidc.pkce') ?? '{}').returnTo).toBe('/projects/p-1/items?view=graph#risk')
    window.history.replaceState({}, '', '/')
  })

  it('a callback tab whose code was already used carries on to the projects if the browser is signed in', async () => {
    storeLogin({ accessToken: makeFakeJwt({ sub: 'sub-1', name: 'Dev User' }), expiresAt: Date.now() + 600_000 })
    render(
      <MemoryRouter initialEntries={['/auth/callback?code=used&state=gone']}>
        <AuthProvider config={testOidcConfig} onNavigateExternal={vi.fn<(url: string) => void>()}>
          <Routes>
            <Route path="/auth/callback" element={<AuthCallbackPage />} />
            <Route path="/projects" element={<AppHeader collapsed={false} onToggleSidebar={() => {}} />} />
          </Routes>
        </AuthProvider>
      </MemoryRouter>,
    )

    expect(await screen.findByRole('button', { name: 'Dev User' })).toBeInTheDocument()
    expect(screen.queryByRole('alert')).not.toBeInTheDocument()
  })

  it('passes language selector changes to each sign-in request', async () => {
    const user = userEvent.setup()
    const navigateExternal = vi.fn<(url: string) => void>()
    render(
      <MemoryRouter>
        <AuthProvider config={testOidcConfig} onNavigateExternal={navigateExternal}>
          <AppHeader collapsed={false} onToggleSidebar={() => {}} />
        </AuthProvider>
      </MemoryRouter>,
    )

    for (const language of ['de', 'en', 'de']) {
      await user.selectOptions(screen.getByRole('combobox'), language)
      await user.click(screen.getByRole('button', { name: language === 'de' ? 'Anmelden' : 'Sign in' }))
      await waitFor(() => expect(navigateExternal).toHaveBeenCalledOnce())
      const url = new URL(navigateExternal.mock.calls[0]![0])
      expect(url.searchParams.get('ui_locales')).toBe(language)
      expect(url.searchParams.get('code_challenge_method')).toBe('S256')
      navigateExternal.mockClear()
    }
    localStorage.removeItem('taramisu.language')
  })

  it('completes OIDC callback, hydrates /me, persists across page refresh, and supports Sign out', async () => {
    const user = userEvent.setup()
    const authUrl = new URL(await buildAuthorizationUrl('/projects', testOidcConfig))
    const state = authUrl.searchParams.get('state')!
    const jwt = makeFakeJwt({
      sub: 'sub-123',
      name: 'Dev User',
      email: 'dev@taramisu.local',
    })

    let revokedToken = ''
    server.use(
      http.post(testOidcConfig.tokenEndpoint, () =>
        HttpResponse.json({
          access_token: jwt,
          refresh_token: 'rt-123',
          expires_in: 600,
        }),
      ),
      http.post(testOidcConfig.revocationEndpoint, async ({ request }) => {
        const form = new URLSearchParams(await request.text())
        revokedToken = form.get('token') ?? ''
        return HttpResponse.json({})
      }),
      http.get('http://api.test/api/v1/me', ({ request }) => {
        expect(request.headers.get('Authorization')).toBe(`Bearer ${jwt}`)
        return HttpResponse.json({
          id: '11111111-1111-1111-1111-111111111111',
          issuer: testOidcConfig.authority,
          subject: 'sub-123',
          name: 'Dev User',
          email: 'dev@taramisu.local',
        })
      }),
    )

    const navigateExternal = vi.fn<(url: string) => void>()

    const { unmount } = render(
      <MemoryRouter initialEntries={[`/auth/callback?code=ok-code&state=${state}`]}>
        <AuthProvider
          config={testOidcConfig}
          apiBaseUrl="http://api.test"
          onNavigateExternal={navigateExternal}
        >
          <Routes>
            <Route path="/auth/callback" element={<AuthCallbackPage />} />
            <Route
              path="/projects"
              element={<AppHeader collapsed={false} onToggleSidebar={() => {}} />}
            />
          </Routes>
        </AuthProvider>
      </MemoryRouter>,
    )

    await waitFor(() => {
      expect(screen.getByRole('button', { name: 'Dev User' })).toBeInTheDocument()
    })

    // Simulate full browser page refresh (remounting the React tree from scratch)
    unmount()
    render(
      <MemoryRouter initialEntries={['/projects']}>
        <AuthProvider
          config={testOidcConfig}
          apiBaseUrl="http://api.test"
          onNavigateExternal={navigateExternal}
        >
          <AppHeader collapsed={false} onToggleSidebar={() => {}} />
        </AuthProvider>
      </MemoryRouter>,
    )

    expect(screen.getByRole('button', { name: 'Dev User' })).toBeInTheDocument()

    await user.click(screen.getByRole('button', { name: 'Dev User' }))
    await user.click(screen.getByRole('button', { name: 'Dark' }))
    expect(document.documentElement).toHaveClass('dark')
    await user.click(screen.getByRole('button', { name: 'Light' }))
    const signOutBtn = screen.getByRole('button', { name: /sign out/i })
    await user.click(signOutBtn)

    expect(revokedToken).toBe('rt-123')
    expect(navigateExternal).toHaveBeenCalledWith(
      expect.stringContaining(testOidcConfig.endSessionEndpoint),
    )
    expect(screen.getByRole('button', { name: /sign in/i })).toBeInTheDocument()
    expect(localStorage.getItem('taramisu.oidc.login')).toBeNull()
  })

  it.each([
    ['en', '?error=invalid_request'],
    ['de', '?error=invalid_request'],
    ['de', ''],
  ])('displays localized callback errors and retries sign-in (%s, %s)', async (language, query) => {
    await i18n.changeLanguage(language)
    const de = language === 'de'
    const user = userEvent.setup()
    const navigateExternal = vi.fn<(url: string) => void>()

    render(
      <MemoryRouter initialEntries={[`/auth/callback${query}`]}>
        <AuthProvider
          config={testOidcConfig}
          apiBaseUrl="http://api.test"
          onNavigateExternal={navigateExternal}
        >
          <StatusProbe />
          <Routes>
            <Route path="/auth/callback" element={<AuthCallbackPage />} />
          </Routes>
        </AuthProvider>
      </MemoryRouter>,
    )

    expect(screen.getByText(de
      ? 'Der Autorisierungscode wird mit Authentik ausgetauscht.'
      : 'Exchanging authorization code with Authentik.')).toBeInTheDocument()
    expect(await screen.findByRole('heading', { name: de ? 'Anmeldung fehlgeschlagen' : 'Sign-in failed' })).toBeInTheDocument()
    expect(screen.getByRole('alert')).toHaveTextContent(de
      ? 'Die Anmeldung ist fehlgeschlagen. Bitte melde dich erneut an.'
      : 'Authentication failed. Please sign in again.')
    expect(screen.queryByText(/Missing authorization code|invalid_request/)).not.toBeInTheDocument()

    await user.click(screen.getByRole('button', { name: de ? 'Erneut versuchen' : 'Try again' }))
    await waitFor(() => {
      expect(navigateExternal).toHaveBeenCalledOnce()
    })
    expect(navigateExternal.mock.calls[0]?.[0]).toContain(testOidcConfig.authorizeEndpoint)
  })

  it('ignores in-flight refresh responses after sign-out and keeps session cleared', async () => {
    // Sign-out revokes the old refresh token, and the late renewal's new one too.
    server.use(http.post(testOidcConfig.revocationEndpoint, () => new HttpResponse(null, { status: 200 })))
    vi.useFakeTimers()
    const jwt = makeFakeJwt({ sub: 'user-refresh-test', name: 'Refresh Test', email: 'test@local' })
    const initialTokens = {
      accessToken: jwt,
      refreshToken: 'rt-pending',
      idToken: null,
      expiresAt: Date.now() + 65_000,
    }

    let resolveRefresh!: (value: Response) => void
    const refreshPromise = new Promise<Response>((resolve) => {
      resolveRefresh = resolve
    })

    const customFetch = vi.fn<typeof fetch>((input: RequestInfo | URL, init?: RequestInit) => {
      const url = String(input)
      if (url.includes('/token/')) {
        return refreshPromise
      }
      return fetch(input, init)
    })

    const { result } = renderHook(() => useAuth(), {
      wrapper: ({ children }) => (
        <AuthProvider
          config={testOidcConfig}
          initialTokens={initialTokens}
          fetchImpl={customFetch}
        >
          {children}
        </AuthProvider>
      ),
    })

    expect(result.current.status).toBe('authenticated')

    // Advance clock to trigger refresh request
    await act(async () => {
      vi.advanceTimersByTime(6_000)
    })

    // Sign out while refresh request is in flight
    await act(async () => {
      await result.current.signOut({ localOnly: true })
    })

    expect(result.current.status).toBe('unauthenticated')
    expect(localStorage.getItem('taramisu.oidc.login')).toBeNull()

    // Now resolve the in-flight refresh response
    await act(async () => {
      resolveRefresh(
        new Response(
          JSON.stringify({
            access_token: makeFakeJwt({ sub: 'user-refreshed' }),
            refresh_token: 'rt-next',
            expires_in: 600,
          }),
          { status: 200, headers: { 'Content-Type': 'application/json' } },
        ),
      )
    })

    // Auth state must remain unauthenticated and storage must remain empty
    expect(result.current.status).toBe('unauthenticated')
    expect(result.current.accessToken).toBeNull()
    expect(result.current.user).toBeNull()
    expect(localStorage.getItem('taramisu.oidc.login')).toBeNull()

    vi.useRealTimers()
  })

  it('immediately clears local session and completes sign-out even if revocation is rejected or stalls', async () => {
    vi.useFakeTimers()
    const jwt = makeFakeJwt({ sub: 'user-revocation-test', name: 'Revocation Test', email: 'test@local' })
    const initialTokens = {
      accessToken: jwt,
      refreshToken: 'rt-revoke',
      idToken: 'id-token-abc',
      expiresAt: Date.now() + 600_000,
    }

    const navigateExternal = vi.fn<(url: string) => void>()

    // 1. Rejected revocation request
    const failingFetch = vi.fn<typeof fetch>((input: RequestInfo | URL, init?: RequestInit) => {
      const url = String(input)
      if (url.includes('/revoke/')) {
        return Promise.reject(new Error('Network offline'))
      }
      return fetch(input, init)
    })

    const { result: rejectedResult, unmount } = renderHook(() => useAuth(), {
      wrapper: ({ children }) => (
        <AuthProvider
          config={testOidcConfig}
          initialTokens={initialTokens}
          fetchImpl={failingFetch}
          onNavigateExternal={navigateExternal}
        >
          {children}
        </AuthProvider>
      ),
    })

    expect(rejectedResult.current.status).toBe('authenticated')

    await act(async () => {
      await rejectedResult.current.signOut()
    })

    expect(rejectedResult.current.status).toBe('unauthenticated')
    expect(localStorage.getItem('taramisu.oidc.login')).toBeNull()
    expect(navigateExternal).toHaveBeenCalledWith(
      expect.stringContaining(testOidcConfig.endSessionEndpoint),
    )

    unmount()
    navigateExternal.mockClear()

    // 2. Never-resolving revocation request
    const hangingFetch = vi.fn<typeof fetch>((input: RequestInfo | URL, init?: RequestInit) => {
      const url = String(input)
      if (url.includes('/revoke/')) {
        return new Promise<Response>(() => {})
      }
      return fetch(input, init)
    })

    const { result: hangingResult } = renderHook(() => useAuth(), {
      wrapper: ({ children }) => (
        <AuthProvider
          config={testOidcConfig}
          initialTokens={initialTokens}
          fetchImpl={hangingFetch}
          onNavigateExternal={navigateExternal}
        >
          {children}
        </AuthProvider>
      ),
    })

    expect(hangingResult.current.status).toBe('authenticated')

    let signOutPromise: Promise<void>
    act(() => {
      signOutPromise = hangingResult.current.signOut()
    })

    // Local authentication must be cleared immediately, even while revocation is still pending
    expect(hangingResult.current.status).toBe('unauthenticated')
    expect(localStorage.getItem('taramisu.oidc.login')).toBeNull()

    // Fast-forward beyond the revocation timeout
    await act(async () => {
      vi.advanceTimersByTime(2500)
      await signOutPromise!
    })

    expect(navigateExternal).toHaveBeenCalledWith(
      expect.stringContaining(testOidcConfig.endSessionEndpoint),
    )

    vi.useRealTimers()
  })
})
