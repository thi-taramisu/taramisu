import { QueryClient, QueryClientProvider, useQuery } from '@tanstack/react-query'
import { act, renderHook, waitFor } from '@testing-library/react'
import { http, HttpResponse } from 'msw'
import { setupServer } from 'msw/node'
import { StrictMode, type ReactNode } from 'react'
import { afterAll, afterEach, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest'
import { ApiProvider, useApi } from '@/api/ApiProvider'
import { AuthProvider } from './AuthContext'
import { buildAuthorizationUrl, type OidcConfig, type TokenSet } from './oidc'
import {
  forgetBrowserSession,
  LOGIN_KEY,
  markBrowserSession,
  openRefreshToken,
  readLogin,
  writeLogin,
  type StoredLogin,
} from './sharedLogin'
import { useAuth } from './useAuth'

const LOCK_NAME = 'taramisu.oidc.login'

/** Exclusive Web Locks as the browser grants them across the tabs of one origin. */
class FakeLocks {
  private held = new Set<string>()
  private queues = new Map<string, Array<() => void>>()
  /** Rejects the next requests, as a browser does for a document that is no longer fully active. */
  failNext = 0

  request(name: string, ...args: [LockOptions, () => Promise<unknown>] | [() => Promise<unknown>]): Promise<unknown> {
    const [options, callback] = args.length === 2 ? args : [{} as LockOptions, args[0]]
    if (this.failNext > 0) {
      this.failNext -= 1
      return Promise.reject(new DOMException('The lock request failed.', 'InvalidStateError'))
    }
    return new Promise((resolve, reject) => {
      const grant = () => {
        this.held.add(name)
        Promise.resolve()
          .then(callback)
          .then(resolve, reject)
          .finally(() => {
            this.held.delete(name)
            this.queues.get(name)?.shift()?.()
          })
      }
      if (!this.held.has(name)) {
        grant()
        return
      }
      const queue = this.queues.get(name) ?? []
      queue.push(grant)
      this.queues.set(name, queue)
      options.signal?.addEventListener('abort', () => {
        const index = queue.indexOf(grant)
        if (index === -1) return
        queue.splice(index, 1)
        reject(new DOMException('The request was aborted.', 'AbortError'))
      })
    })
  }

  /** How many requests wait for the lock. */
  queued(name: string): number {
    return this.queues.get(name)?.length ?? 0
  }

  asLockManager(): Pick<LockManager, 'request'> {
    return this as unknown as Pick<LockManager, 'request'>
  }
}

const config: OidcConfig = {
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

const server = setupServer()
const silentSetItem = Storage.prototype.setItem
/** Refresh tokens and codes sent to the token endpoint, and `revoke:<token>` for revocations, in order. */
const requests: string[] = []
let renewals = 0

beforeAll(() => server.listen({ onUnhandledFrame: 'error' }))
beforeEach(() => {
  // Browsers tell the other tabs about every change of localStorage; jsdom has no other tabs, so tell this one.
  for (const method of ['setItem', 'removeItem'] as const) {
    const original = Storage.prototype[method]
    vi.spyOn(Storage.prototype, method).mockImplementation(function (this: Storage, ...args: [string, string]) {
      original.apply(this, args)
      if (this === localStorage && args[0] === LOGIN_KEY) {
        queueMicrotask(() => window.dispatchEvent(new StorageEvent('storage', { key: LOGIN_KEY })))
      }
    })
  }
})
afterEach(() => {
  vi.restoreAllMocks()
  vi.unstubAllEnvs()
  vi.useRealTimers()
  server.resetHandlers()
  sessionStorage.clear()
  requests.length = 0
  renewals = 0
  respondToTokenRequests = undefined
  window.history.replaceState({}, '', '/')
})
afterAll(() => server.close())

function jwt(sub: string, nonce = ''): string {
  return `${btoa(JSON.stringify({ alg: 'RS256' }))}.${btoa(JSON.stringify({ sub, name: sub, nonce }))}.sig`
}

/** Tokens close to expiry, so a tab renews them right away. */
function dueTokens(refreshToken = 'rt-0'): TokenSet {
  return { accessToken: jwt('dev', refreshToken), refreshToken, idToken: 'id-0', expiresAt: Date.now() + 30_000 }
}

function freshTokens(refreshToken = 'rt-0'): TokenSet {
  return { ...dueTokens(refreshToken), expiresAt: Date.now() + 600_000 }
}

function login(tokens: TokenSet, change: Partial<StoredLogin> = {}): StoredLogin {
  return { id: 'login-1', tokens, userId: 'user-1', renewedAt: 0, ...change }
}

/** Signs the browser in; refresh tokens written here stay unsealed, which the app accepts (see openRefreshToken). */
function signInBrowser(tokens: TokenSet, change: Partial<StoredLogin> = {}) {
  markBrowserSession()
  writeLogin(login(tokens, change))
}

async function storedRefreshToken() {
  const sealed = readLogin()?.tokens.refreshToken
  return sealed ? openRefreshToken(sealed) : null
}

type Respond = () => Response | Promise<Response>
let respondToTokenRequests: Respond | undefined

/**
 * Authentik's token and revocation endpoints. Records each request the moment it is sent, so assertions do not depend
 * on when a mocked server gets to it. `respond` replaces the renewal answer; throwing from it drops the connection.
 */
async function answerAuthentik(url: string, body: string): Promise<Response> {
  const form = new URLSearchParams(body)
  if (url === config.revocationEndpoint) {
    requests.push(`revoke:${form.get('token')}`)
    return new Response(null, { status: 200 })
  }
  requests.push(form.get('refresh_token') ?? `code:${form.get('code')}`)
  if (respondToTokenRequests) return respondToTokenRequests()
  return renewed()
}

/** What the tabs send to Authentik; anything else (the API) goes to MSW. */
const tabFetch: typeof fetch = async (input, init) => {
  const url = String(input)
  if (url === config.tokenEndpoint || url === config.revocationEndpoint) return answerAuthentik(url, String(init?.body ?? ''))
  return fetch(input, init)
}

function authentik(respond?: Respond) {
  respondToTokenRequests = respond
  // For code that uses the global fetch, such as the API client.
  server.use(
    http.post(config.tokenEndpoint, async ({ request }) => answerAuthentik(config.tokenEndpoint, await request.text())),
    http.post(config.revocationEndpoint, async ({ request }) => answerAuthentik(config.revocationEndpoint, await request.text())),
  )
}

function renewed() {
  renewals += 1
  return HttpResponse.json({
    access_token: jwt('dev', `renewed-${renewals}`),
    refresh_token: `rt-${renewals}`,
    id_token: `id-${renewals}`,
    expires_in: 600,
  })
}

/** A login stored by the per-tab version, which kept it in the tab's sessionStorage. */
function keepLegacySession() {
  sessionStorage.setItem('taramisu.oidc.session', JSON.stringify({ tokens: freshTokens('rt-legacy') }))
}

/** One browser tab with the app, which renders `Page` for its content. */
function openTab(locks: FakeLocks, navigate = vi.fn<(url: string) => void>(), apiBaseUrl?: string) {
  const tab = renderHook(() => useAuth(), {
    wrapper: ({ children }: { children: ReactNode }) => (
      <StrictMode>
        <AuthProvider config={config} loginLocks={locks.asLockManager()} onNavigateExternal={navigate} apiBaseUrl={apiBaseUrl} fetchImpl={tabFetch}>
          <span data-testid="page" />
          {children}
        </AuthProvider>
      </StrictMode>
    ),
  })
  return { ...tab, navigate }
}

describe('one login shared by all tabs', () => {
  it('a new tab starts signed in with the login of the browser', () => {
    signInBrowser(freshTokens())

    const tab = openTab(new FakeLocks())

    expect(tab.result.current.status).toBe('authenticated')
    expect(tab.navigate).not.toHaveBeenCalled()
  })

  it('tabs that are due at the same time renew the login once and all use the new tokens', async () => {
    authentik()
    signInBrowser(dueTokens())
    const locks = new FakeLocks()

    const tabs = [openTab(locks), openTab(locks), openTab(locks)]

    await waitFor(async () => expect(await storedRefreshToken()).toBe('rt-1'))
    for (const tab of tabs) {
      await waitFor(() => expect(tab.result.current.accessToken).toBe(readLogin()?.tokens.accessToken))
    }
    expect(requests).toEqual(['rt-0'])
  })

  it('the refresh token is stored encrypted, and is useless once the browser session has ended', async () => {
    authentik()
    signInBrowser(dueTokens())
    openTab(new FakeLocks())
    await waitFor(async () => expect(await storedRefreshToken()).toBe('rt-1'))

    expect(localStorage.getItem(LOGIN_KEY)).not.toContain('rt-1')
    forgetBrowserSession()
    markBrowserSession()
    expect(await storedRefreshToken()).toBeNull()
  })

  it('a tab restored from the back/forward cache takes the tokens renewed meanwhile instead of reusing its own', async () => {
    authentik()
    signInBrowser(freshTokens('rt-old'))
    const tab = openTab(new FakeLocks())
    // Delivers the storage event of the sign-in above before the page goes into the cache.
    await act(async () => {})
    // Another tab renewed while this page was in the cache, which delivers no storage events.
    silentSetItem.call(localStorage, LOGIN_KEY, JSON.stringify(login(freshTokens('rt-newer'), { renewedAt: Date.now() })))

    act(() => {
      window.dispatchEvent(new PageTransitionEvent('pageshow', { persisted: true }))
    })

    await waitFor(() => expect(tab.result.current.accessToken).toBe(freshTokens('rt-newer').accessToken))
    expect(requests).toEqual([])
  })

  it('signing out in one tab signs out every tab and revokes the login once', async () => {
    authentik()
    signInBrowser(freshTokens())
    const locks = new FakeLocks()
    const clicked = openTab(locks)
    const other = openTab(locks)

    await act(async () => {
      await clicked.result.current.signOut()
    })

    await waitFor(() => expect(other.result.current.status).toBe('unauthenticated'))
    expect(clicked.result.current.status).toBe('unauthenticated')
    expect(readLogin()).toBeNull()
    expect(requests).toEqual(['revoke:rt-0'])
    expect(clicked.navigate).toHaveBeenCalledWith(expect.stringContaining(config.endSessionEndpoint))
    expect(other.navigate).not.toHaveBeenCalled()
  })

  it('signing in in one tab signs in the others, replacing and revoking a login signed in meanwhile', async () => {
    authentik()
    signInBrowser(freshTokens('rt-earlier'))
    const locks = new FakeLocks()
    const other = openTab(locks)
    const signingIn = openTab(locks)
    const state = new URL(await buildAuthorizationUrl('/projects', config)).searchParams.get('state')!

    await act(async () => {
      await signingIn.result.current.completeCallback(new URLSearchParams({ code: 'c-1', state }))
    })

    await waitFor(async () => expect(await storedRefreshToken()).toBe('rt-1'))
    await waitFor(() => expect(other.result.current.accessToken).toBe(readLogin()?.tokens.accessToken))
    await waitFor(() => expect(requests).toEqual(['code:c-1', 'revoke:rt-earlier']))
  })

  it('a sign-in waiting for another tab is not stored if the tab signs out meanwhile, and its login is revoked', async () => {
    authentik()
    signInBrowser(freshTokens())
    const locks = new FakeLocks()
    const tab = openTab(locks)
    const state = new URL(await buildAuthorizationUrl('/projects', config)).searchParams.get('state')!
    let release!: () => void
    // Another tab's renewal holds the lock while the new login waits to be stored.
    void locks.request(LOCK_NAME, () => new Promise<void>((done) => { release = done }))
    await waitFor(() => expect(release).toBeTypeOf('function'))

    let signedIn!: Promise<string>
    act(() => {
      signedIn = tab.result.current.completeCallback(new URLSearchParams({ code: 'c-1', state }))
    })
    await waitFor(() => expect(locks.queued(LOCK_NAME)).toBe(1))
    let signedOut!: Promise<void>
    act(() => {
      signedOut = tab.result.current.signOut({ localOnly: true })
    })
    release()
    await act(async () => {
      await signedIn
      await signedOut
    })

    expect(readLogin()).toBeNull()
    expect(tab.result.current.status).toBe('unauthenticated')
    await waitFor(() => expect(requests.toSorted()).toEqual(['code:c-1', 'revoke:rt-0', 'revoke:rt-1']))
  })

  it('a sign-in that cannot get the lock fails and revokes its login', async () => {
    authentik()
    markBrowserSession()
    const locks = new FakeLocks()
    const tab = openTab(locks)
    const state = new URL(await buildAuthorizationUrl('/projects', config)).searchParams.get('state')!
    locks.failNext = 1

    await act(async () => {
      await expect(tab.result.current.completeCallback(new URLSearchParams({ code: 'c-1', state }))).rejects.toThrow('The lock request failed.')
    })

    expect(readLogin()).toBeNull()
    expect(tab.result.current.status).toBe('unauthenticated')
    await waitFor(() => expect(requests).toEqual(['code:c-1', 'revoke:rt-1']))
  })

  it('a 401 from /api/v1/me right after signing in keeps the login', async () => {
    authentik()
    server.use(http.get('http://api.test/api/v1/me', () => new HttpResponse(null, { status: 401 })))
    markBrowserSession()
    const tab = openTab(new FakeLocks(), undefined, 'http://api.test')
    const state = new URL(await buildAuthorizationUrl('/projects', config)).searchParams.get('state')!

    await act(async () => {
      await tab.result.current.completeCallback(new URLSearchParams({ code: 'c-1', state }))
    })

    expect(tab.result.current.status).toBe('authenticated')
    expect(readLogin()).not.toBeNull()
    expect(requests).toEqual(['code:c-1'])
  })

  it('a login from an earlier browser session is dropped, as Authentik drops its session cookie', () => {
    signInBrowser(freshTokens())
    forgetBrowserSession()

    const tab = openTab(new FakeLocks())

    expect(tab.result.current.status).toBe('unauthenticated')
    expect(readLogin()).toBeNull()
  })
})

describe('logins of the per-tab version', () => {
  it('a tab with one signs in again to its page, showing nothing meanwhile, instead of reusing the tokens', async () => {
    markBrowserSession()
    keepLegacySession()
    window.history.replaceState({}, '', '/projects/p-1?tab=risk')

    const tab = openTab(new FakeLocks())

    expect(document.querySelector('[data-testid="page"]')).toBeNull()
    await waitFor(() => expect(tab.navigate).toHaveBeenCalledOnce())
    expect(tab.navigate.mock.calls[0]?.[0]).toContain(config.authorizeEndpoint)
    expect(JSON.parse(sessionStorage.getItem('taramisu.oidc.pkce') ?? '{}').returnTo).toBe('/projects/p-1?tab=risk')
    expect(sessionStorage.getItem('taramisu.oidc.session')).toBeNull()
  })

  it('a tab with one uses the shared login if another tab has signed in already', () => {
    signInBrowser(freshTokens())
    keepLegacySession()

    const tab = openTab(new FakeLocks())

    expect(tab.result.current.status).toBe('authenticated')
    expect(document.querySelector('[data-testid="page"]')).not.toBeNull()
    expect(tab.navigate).not.toHaveBeenCalled()
  })
})

describe('a 401 from the API', () => {
  it('takes the tokens another tab renewed meanwhile, without asking Authentik', async () => {
    authentik()
    signInBrowser(freshTokens('rt-old'))
    const tab = openTab(new FakeLocks())
    await act(async () => {})
    const rejected = tab.result.current.accessToken
    // The storage event of that renewal has not arrived in this tab yet.
    silentSetItem.call(localStorage, LOGIN_KEY, JSON.stringify(login(freshTokens('rt-newer'), { renewedAt: Date.now() })))

    let recovered = false
    await act(async () => {
      recovered = await tab.result.current.recoverSession(rejected)
    })

    expect(recovered).toBe(true)
    expect(tab.result.current.accessToken).toBe(freshTokens('rt-newer').accessToken)
    expect(requests).toEqual([])
  })

  it('renews a token the API rejects although it looks valid here, for example after the laptop slept', async () => {
    authentik()
    signInBrowser(freshTokens())
    const tab = openTab(new FakeLocks())
    const rejected = tab.result.current.accessToken

    let recovered = false
    await act(async () => {
      recovered = await tab.result.current.recoverSession(rejected)
    })

    expect(recovered).toBe(true)
    expect(tab.result.current.status).toBe('authenticated')
    expect(requests).toEqual(['rt-0'])
  })

  it('keeps the login if the API rejects tokens this browser has just renewed, which renewing again would not fix', async () => {
    // A new API replica that cannot reach Authentik yet, say. Authentik decides at the next renewal.
    authentik()
    signInBrowser(freshTokens(), { renewedAt: Date.now() })
    const locks = new FakeLocks()
    const tab = openTab(locks)
    const other = openTab(locks)

    let recovered = true
    await act(async () => {
      recovered = await tab.result.current.recoverSession(tab.result.current.accessToken)
    })

    expect(recovered).toBe(false)
    expect(tab.result.current.status).toBe('authenticated')
    expect(other.result.current.status).toBe('authenticated')
    expect(readLogin()).not.toBeNull()
    expect(requests).toEqual([])
  })

  it('a query rejected for an expired token loads again with the renewed one', async () => {
    authentik()
    // Valid by the browser's clock, expired by the server's (a clock behind, or a laptop that slept).
    signInBrowser(freshTokens())
    const expired = readLogin()!.tokens.accessToken
    const seen = await loadMe(expired)

    expect(seen[0]).toBe('expired')
    expect(seen.at(-1)).toBe('renewed')
  })

  it('a request whose token has expired by the browser clock waits for the renewal instead of failing', async () => {
    authentik()
    signInBrowser({ ...freshTokens(), expiresAt: Date.now() - 1_000 })
    const expired = readLogin()!.tokens.accessToken
    const seen = await loadMe(expired)

    expect(seen).not.toContain('expired')
  })
})

/** Loads /api/v1/me through the app's API client; the API rejects `expired`. Returns which token each request sent. */
async function loadMe(expired: string) {
  const seen: string[] = []
  server.use(
    http.get('*/api/v1/me', ({ request }) => {
      const token = request.headers.get('Authorization')?.replace('Bearer ', '') ?? ''
      seen.push(token === expired ? 'expired' : 'renewed')
      if (token === expired) return new HttpResponse(null, { status: 401 })
      return HttpResponse.json({ id: 'user-1', issuer: 'i', subject: 'dev', name: 'dev', email: '' })
    }),
  )
  vi.stubEnv('VITE_API_BASE_URL', 'http://api.test')
  const queryClient = new QueryClient({ defaultOptions: { queries: { retry: false } } })
  const { result } = renderHook(
    () => {
      const { client } = useApi()
      return useQuery({ queryKey: ['me'], queryFn: async () => (await client.GET('/api/v1/me')).data ?? null })
    },
    {
      wrapper: ({ children }: { children: ReactNode }) => (
        <QueryClientProvider client={queryClient}>
          <AuthProvider config={config} loginLocks={new FakeLocks().asLockManager()} onNavigateExternal={vi.fn<(url: string) => void>()}>
            <ApiProvider>{children}</ApiProvider>
          </AuthProvider>
        </QueryClientProvider>
      ),
    },
  )
  await waitFor(() => expect(result.current.data?.id).toBe('user-1'))
  return seen
}

describe('renewals that fail', () => {
  it('a renewal Authentik does not answer is tried again by one tab at a time instead of signing out', async () => {
    let failing = true
    authentik(() => {
      if (failing) throw new TypeError('Failed to fetch')
      return renewed()
    })
    vi.useFakeTimers({ toFake: ['setTimeout', 'clearTimeout', 'Date'] })
    signInBrowser(dueTokens())
    const locks = new FakeLocks()
    const tabs = [openTab(locks), openTab(locks)]

    await act(async () => {
      await vi.advanceTimersByTimeAsync(5_000)
    })
    // Neither tab resends the token while Authentik may still be working on the first request.
    expect(requests).toEqual(['rt-0'])
    expect(tabs.every((tab) => tab.result.current.status === 'authenticated')).toBe(true)

    failing = false
    // Past the retry delay, with room for a slow runner, but short of a second one.
    await act(async () => {
      await vi.advanceTimersByTimeAsync(15_000)
    })

    await vi.waitFor(async () => expect(await storedRefreshToken()).toBe('rt-1'), { timeout: 3_000 })
    expect(requests).toEqual(['rt-0', 'rt-0'])
    expect(tabs.every((tab) => tab.result.current.status === 'authenticated')).toBe(true)
  })

  it('an error page in front of Authentik is tried again, not taken for an ended login', async () => {
    authentik(() => new HttpResponse('<html>Bad request</html>', { status: 400, headers: { 'Content-Type': 'text/html' } }))
    signInBrowser(dueTokens())
    const tab = openTab(new FakeLocks())

    await waitFor(() => expect(requests).toEqual(['rt-0']))
    await act(async () => {})
    expect(tab.result.current.status).toBe('authenticated')
    expect(readLogin()).not.toBeNull()
  })

  it('a login Authentik has ended signs out every tab', async () => {
    authentik(() => HttpResponse.json({ error: 'invalid_grant' }, { status: 400 }))
    signInBrowser(dueTokens())
    const locks = new FakeLocks()
    const tabs = [openTab(locks), openTab(locks)]

    for (const tab of tabs) {
      await waitFor(() => expect(tab.result.current.status).toBe('unauthenticated'))
    }
    expect(readLogin()).toBeNull()
    expect(requests).toEqual(['rt-0'])
  })

  it('a failed lock request makes the tab try again later instead of stopping its renewals', async () => {
    authentik()
    vi.useFakeTimers({ toFake: ['setTimeout', 'clearTimeout', 'Date'] })
    signInBrowser(dueTokens())
    const locks = new FakeLocks()
    locks.failNext = 1
    openTab(locks)

    await act(async () => {
      await vi.advanceTimersByTimeAsync(1_000)
    })
    expect(requests).toEqual([])
    await act(async () => {
      await vi.advanceTimersByTimeAsync(15_000)
    })

    await vi.waitFor(() => expect(requests).toEqual(['rt-0']), { timeout: 3_000 })
    // Ends only once the renewal has stored its login, so it cannot write into the next test's browser.
    await vi.waitFor(async () => expect(await storedRefreshToken()).toBe('rt-1'), { timeout: 3_000 })
  })

  it('a timer that fires before the login is due waits for it again instead of stopping', async () => {
    // The tab scheduled from tokens another tab has since stored with a later expiry, as after a clock change.
    authentik()
    vi.useFakeTimers({ toFake: ['setTimeout', 'clearTimeout', 'Date'] })
    signInBrowser(dueTokens())
    openTab(new FakeLocks())
    silentSetItem.call(localStorage, LOGIN_KEY, JSON.stringify(login({ ...dueTokens(), expiresAt: Date.now() + 120_000 })))

    await act(async () => {
      await vi.advanceTimersByTimeAsync(1_000)
    })
    expect(requests).toEqual([])

    // Due a minute before the later expiry; a few seconds more for a slow runner.
    await act(async () => {
      await vi.advanceTimersByTimeAsync(65_000)
    })
    await vi.waitFor(() => expect(requests).toEqual(['rt-0']), { timeout: 3_000 })
    // Ends only once the renewal has stored its login, so it cannot write into the next test's browser.
    await vi.waitFor(async () => expect(await storedRefreshToken()).toBe('rt-1'), { timeout: 3_000 })
  })

  it('a renewal that stores its login just after a sign-out cleared it is signed out and revoked too', async () => {
    authentik()
    signInBrowser(freshTokens())
    const locks = new FakeLocks()
    const tab = openTab(locks)
    let finishRenewal!: () => void
    // Another tab's renewal holds the lock and stores the same login only after the sign-out has cleared it.
    void locks.request(LOCK_NAME, async () => {
      await new Promise<void>((done) => { finishRenewal = done })
      writeLogin(login(freshTokens('rt-recreated'), { renewedAt: Date.now() }))
    })
    await waitFor(() => expect(finishRenewal).toBeTypeOf('function'))

    let signedOut!: Promise<void>
    act(() => {
      signedOut = tab.result.current.signOut({ localOnly: true })
    })
    expect(readLogin()).toBeNull()
    finishRenewal()
    await act(async () => {
      await signedOut
    })

    expect(readLogin()).toBeNull()
    // Both revocations run at once, in either order.
    expect(requests.toSorted()).toEqual(['revoke:rt-0', 'revoke:rt-recreated'])
  })

  it('a sign-out keeps a login that another tab signed in with after it', async () => {
    authentik()
    signInBrowser(freshTokens())
    const locks = new FakeLocks()
    const tab = openTab(locks)
    let finishSignIn!: () => void
    void locks.request(LOCK_NAME, async () => {
      await new Promise<void>((done) => { finishSignIn = done })
      writeLogin(login(freshTokens('rt-next-user'), { id: 'login-2', renewedAt: Date.now() }))
    })
    await waitFor(() => expect(finishSignIn).toBeTypeOf('function'))

    let signedOut!: Promise<void>
    act(() => {
      signedOut = tab.result.current.signOut({ localOnly: true })
    })
    finishSignIn()
    await act(async () => {
      await signedOut
    })

    expect(readLogin()?.id).toBe('login-2')
    expect(requests).toEqual(['revoke:rt-0'])
  })

  it('a sign-out during a renewal in another tab revokes the new refresh token and stays signed out', async () => {
    let answer!: () => void
    authentik(
      () =>
        new Promise<Response>((resolve) => {
          answer = () => resolve(HttpResponse.json({ access_token: jwt('dev', 'late'), refresh_token: 'rt-late', expires_in: 600 }))
        }),
    )
    signInBrowser(dueTokens())
    const locks = new FakeLocks()
    openTab(locks)
    const clicked = openTab(locks)
    await waitFor(() => expect(requests).toEqual(['rt-0']))

    await act(async () => {
      await clicked.result.current.signOut({ localOnly: true })
    })
    answer()

    await waitFor(() => expect(requests).toEqual(['rt-0', 'revoke:rt-0', 'revoke:rt-late']))
    expect(readLogin()).toBeNull()
  })
})
