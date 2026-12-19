import { useCallback, useEffect, useMemo, useRef, useState, type ReactNode } from 'react'
import { createApiClient } from '@/api/client'
import {
  buildAuthorizationUrl,
  buildEndSessionUrl,
  exchangeAuthorizationCode,
  generateRandomString,
  getOidcConfig,
  isLoginRejected,
  parseJwtClaims,
  refreshAccessToken,
  revokeToken,
  type OidcConfig,
  type TokenSet,
} from './oidc'
import {
  clearLogin,
  defaultLocks,
  loginOfThisBrowserSession,
  openRefreshToken,
  readLogin,
  sealRefreshToken,
  takeLegacySession,
  watchLogin,
  withLoginLock,
  writeLogin,
  type StoredLogin,
} from './sharedLogin'
import {
  AuthContext,
  type AuthContextValue,
  type AuthenticatedUser,
  type SignOutOptions,
} from './useAuth'

export interface AuthProviderProps {
  children: ReactNode
  /** Signs in with these tokens as the browser's login (tests); null signs out. */
  initialTokens?: TokenSet | null
  config?: OidcConfig
  apiBaseUrl?: string
  fetchImpl?: typeof fetch
  onNavigateExternal?: (url: string) => void
  /** Web Locks that keep tabs from changing the shared login at once; null runs without them (see sharedLogin.ts). */
  loginLocks?: Pick<LockManager, 'request'> | null
}

// Tokens are renewed this long before the access token expires.
const manualRetryUntilKey = 'taramisu.oidc.manualRetryUntil'
const requiresManualRetry = () => Number(sessionStorage.getItem(manualRetryUntilKey)) > Date.now()
const REFRESH_LEAD_MS = 60_000
// A request does not go out with an access token that expires sooner than this; it is renewed first (after sleep, say).
const FRESH_MARGIN_MS = 5_000
// After a renewal without an answer, no tab of the browser sends the refresh token again for this long. Authentik may
// have renewed although its answer never arrived; it then accepts the replaced token only within a 30-second grace
// period (pinned in iam/blueprints/taramisu.yaml), and the first resend comes after at most TOKEN_REQUEST_TIMEOUT_MS
// plus this. Later resends can only fail where the first one did not get through either.
const RETRY_DELAY_MS = 12_000
// A token the API rejects although this browser got it so recently is not too old: the API has a problem of its own.
const RECENT_RENEWAL_MS = 30_000
const REVOKE_TIMEOUT_MS = 2_000

type Outcome =
  | { kind: 'login'; login: StoredLogin }
  | { kind: 'signed-out'; revoke?: string }
  | { kind: 'retry' }

function defaultNavigateExternal(url: string) {
  window.location.assign(url)
}

function deriveUserFromTokens(
  tokens: TokenSet | null,
  userId?: string,
): AuthenticatedUser | null {
  if (!tokens) return null
  const claims = parseJwtClaims(tokens.accessToken)
  if (!claims) {
    return { id: userId, sub: 'authenticated', name: 'Authenticated User', email: '' }
  }
  return {
    id: userId,
    sub: claims.sub,
    name: claims.name,
    email: claims.email,
  }
}

function initialLogin(initialTokens: TokenSet | null | undefined): StoredLogin | null {
  if (initialTokens === undefined) return loginOfThisBrowserSession()
  if (!initialTokens) {
    clearLogin()
    return null
  }
  const login = { id: 'initial', tokens: initialTokens, renewedAt: Date.now() }
  writeLogin(login)
  return login
}

function currentPath(): string {
  const { pathname, search, hash } = window.location
  return `${pathname}${search}${hash}`
}

export function AuthProvider({
  children,
  initialTokens,
  config,
  apiBaseUrl,
  fetchImpl = fetch,
  onNavigateExternal = defaultNavigateExternal,
  loginLocks,
}: AuthProviderProps) {
  const oidcConfig = useMemo(() => config ?? getOidcConfig(), [config])
  const locks = useMemo(() => (loginLocks === undefined ? defaultLocks() : loginLocks), [loginLocks])
  // Changes whenever this tab's login ends or a new one starts, so late results of the old one are dropped.
  const generationRef = useRef(0)
  const [start] = useState(() => {
    const legacy = initialTokens === undefined && takeLegacySession()
    const login = initialLogin(initialTokens)
    const callbackPath = new URL(oidcConfig.redirectUri, window.location.origin).pathname
    // A tab of the per-tab version signs in again; it shows nothing meanwhile instead of a signed-out page.
    return { login, legacyRedirect: legacy && !login && window.location.pathname !== callbackPath }
  })
  const loginId = useRef(start.login?.id)
  const [dataSession, setDataSession] = useState(0)
  const [signInFailed, setSignInFailed] = useState(requiresManualRetry)
  const [expired, setExpired] = useState(() => Boolean(start.login && start.login.tokens.expiresAt <= Date.now()))
  const [signedOutInAnotherTab, setSignedOutInAnotherTab] = useState(false)
  const [endingSession, setEndingSession] = useState(false)
  const [tokens, setTokens] = useState<TokenSet | null>(start.login?.tokens ?? null)
  const [user, setUser] = useState<AuthenticatedUser | null>(() =>
    deriveUserFromTokens(start.login?.tokens ?? null, start.login?.userId),
  )
  // The tokens this tab uses right now, for callbacks that run outside a render.
  const tokensRef = useRef(tokens)
  const [retries, setRetries] = useState(0)

  /** Revokes a refresh token as stored (sealed) or as Authentik issued it, without ever blocking for long. */
  const revokeQuietly = useCallback(
    async (refreshToken: string) => {
      try {
        await Promise.race([
          (async () => {
            const token = await openRefreshToken(refreshToken)
            if (token) await revokeToken(token, oidcConfig, fetchImpl)
          })(),
          new Promise((_, reject) => setTimeout(() => reject(new Error('timeout')), REVOKE_TIMEOUT_MS)),
        ])
      } catch {
        // Best-effort remote revocation: network errors or timeouts must not prevent sign-out or redirect.
      }
    },
    [fetchImpl, oidcConfig],
  )

  /** Shows the given login, or signed out; does nothing if this tab already uses these tokens. */
  const apply = useCallback((login: StoredLogin | null) => {
    if (loginId.current !== login?.id) {
      loginId.current = login?.id
      setDataSession(value => value + 1)
      setEndingSession(false)
    }
    const current = tokensRef.current
    if (!login) {
      if (current) generationRef.current += 1
      tokensRef.current = null
      setTokens(null)
      setUser(null)
      return
    }
    if (current?.accessToken === login.tokens.accessToken) {
      if (login.userId) setUser((prev) => (prev && prev.id !== login.userId ? { ...prev, id: login.userId } : prev))
      return
    }
    setExpired(login.tokens.expiresAt <= Date.now())
    tokensRef.current = login.tokens
    setTokens(login.tokens)
    setUser(deriveUserFromTokens(login.tokens, login.userId))
  }, [])

  // Another tab signed in, renewed, or signed out. Read once more after subscribing, for a change in between.
  useEffect(() => {
    const unwatch = watchLogin((restored) => {
      const login = readLogin()
      if (!restored && !login && tokensRef.current) setSignedOutInAnotherTab(true)
      if (login || restored) setSignedOutInAnotherTab(false)
      if (restored) setEndingSession(false)
      setSignInFailed(!login && requiresManualRetry())
      if (restored && login && login.tokens.expiresAt <= Date.now()) setRetries(-1)
      setExpired(Boolean(login && login.tokens.expiresAt <= Date.now()))
      apply(login)
    })
    queueMicrotask(() => apply(readLogin()))
    return unwatch
  }, [apply])

  /**
   * Gets valid tokens for the browser's login. Runs under the login lock and reads the stored login first, so a tab
   * never renews with a refresh token another tab has already replaced: Authentik would end the whole login.
   */
  const renew = useCallback(
    (rejectedAccessToken?: string): Promise<Outcome> =>
      withLoginLock(locks, async (): Promise<Outcome> => {
        const stored = readLogin()
        if (!stored) return { kind: 'signed-out' }
        const now = Date.now()
        if (rejectedAccessToken === undefined) {
          // Another tab may have renewed already.
          if (stored.tokens.expiresAt - now > REFRESH_LEAD_MS) return { kind: 'login', login: stored }
        } else {
          // The API rejected an access token another tab has replaced since.
          if (stored.tokens.accessToken !== rejectedAccessToken) return { kind: 'login', login: stored }
          // Renewing again would not help, and signing every tab out for an API problem (a replica that cannot reach
          // Authentik yet, say) would be worse. Authentik decides at the next renewal whether the login is still valid.
          const age = now - stored.renewedAt
          if (stored.tokens.refreshToken && age >= 0 && age < RECENT_RENEWAL_MS) return { kind: 'login', login: stored }
        }
        // A tab sent the refresh token moments ago without getting an answer; wait instead of resending it.
        const sinceAttempt = stored.attemptedAt === undefined ? Infinity : now - stored.attemptedAt
        if (sinceAttempt >= 0 && sinceAttempt < RETRY_DELAY_MS) return { kind: 'retry' }
        const refreshToken = stored.tokens.refreshToken && (await openRefreshToken(stored.tokens.refreshToken))
        if (!refreshToken) {
          clearLogin()
          return { kind: 'signed-out' }
        }

        writeLogin({ ...stored, attemptedAt: now })
        let next: TokenSet
        try {
          next = await refreshAccessToken(refreshToken, oidcConfig, fetchImpl)
        } catch (error) {
          // Authentik unreachable or answering with an error page: tried again every RETRY_DELAY_MS for as long as that
          // lasts. Signing out would not help before Authentik answers again, and the login simply continues once it
          // does; only Authentik decides that it has ended.
          if (!isLoginRejected(error)) return { kind: 'retry' }
          if (readLogin()?.tokens.refreshToken === stored.tokens.refreshToken) clearLogin()
          return { kind: 'signed-out' }
        }
        // A sign-out does not wait for the lock, so the login may be gone or replaced by now.
        const current = readLogin()
        if (current?.id !== stored.id || current.tokens.refreshToken !== stored.tokens.refreshToken) {
          if (!current) return { kind: 'signed-out', revoke: next.refreshToken ?? undefined }
          if (next.refreshToken) void revokeQuietly(next.refreshToken)
          return { kind: 'login', login: current }
        }
        const sealed = next.refreshToken ? await sealRefreshToken(next.refreshToken) : stored.tokens.refreshToken
        const login: StoredLogin = {
          id: stored.id,
          tokens: { ...next, refreshToken: sealed },
          userId: stored.userId,
          renewedAt: Date.now(),
        }
        writeLogin(login)
        return { kind: 'login', login }
      }).catch((): Outcome => ({ kind: 'retry' })),
    [fetchImpl, locks, oidcConfig, revokeQuietly],
  )

  const settle = useCallback(
    (outcome: Outcome) => {
      if (outcome.kind === 'retry') {
        setRetries((count) => Math.max(0, count) + 1)
        return
      }
      setRetries(0)
      apply(outcome.kind === 'login' ? outcome.login : null)
    },
    [apply],
  )

  /** Revokes a refresh token the renewal left without a login, even if this tab has moved on meanwhile. */
  const revokeOrphan = useCallback(
    (outcome: Outcome) => {
      if (outcome.kind === 'signed-out' && outcome.revoke) void revokeQuietly(outcome.revoke)
    },
    [revokeQuietly],
  )

  // One renewal per token at a time, however many requests of this tab ask for it.
  const pendingRef = useRef(new Map<string, Promise<Outcome>>())
  const renewOnce = useCallback(
    (key: string, rejectedAccessToken?: string) => {
      const pending = pendingRef.current.get(key)
      if (pending) return pending
      const outcome = renew(rejectedAccessToken).finally(() => pendingRef.current.delete(key))
      pendingRef.current.set(key, outcome)
      return outcome
    },
    [renew],
  )

  useEffect(() => {
    if (!tokens) return undefined
    const generation = generationRef.current
    let cancelled = false
    let timer = 0
    const schedule = (delayMs: number) => {
      timer = window.setTimeout(async () => {
        const outcome = await renewOnce(tokens.accessToken)
        revokeOrphan(outcome)
        if (cancelled || generationRef.current !== generation) return
        // Not due by the stored login (a clock that stepped back, say): nothing changes, so wait for it again.
        if (outcome.kind === 'login' && outcome.login.tokens.accessToken === tokens.accessToken) {
          schedule(Math.max(1_000, outcome.login.tokens.expiresAt - Date.now() - REFRESH_LEAD_MS))
          return
        }
        settle(outcome)
      }, delayMs)
    }
    const expire = () => {
      if (tokensRef.current !== tokens) return
      setExpired(true)
    }
    const expiryTimer = window.setTimeout(expire, Math.max(0, tokens.expiresAt - Date.now()))
    // Recompute the timer when Back restores an overdue login.
    schedule(retries > 0 ? RETRY_DELAY_MS : Math.max(0, tokens.expiresAt - Date.now() - (tokens.refreshToken ? REFRESH_LEAD_MS : 0)))
    return () => {
      cancelled = true
      window.clearTimeout(expiryTimer)
      window.clearTimeout(timer)
    }
  }, [renewOnce, retries, revokeOrphan, settle, tokens])

  const recoverSession = useCallback(
    async (rejectedAccessToken: string | null) => {
      if (!rejectedAccessToken || !tokensRef.current) return false
      const generation = generationRef.current
      const outcome = await renewOnce(rejectedAccessToken, rejectedAccessToken)
      revokeOrphan(outcome)
      if (generationRef.current !== generation) return false
      if (outcome.kind === 'signed-out') {
        const now = Date.now()
        const previous = Number(sessionStorage.getItem('taramisu.oidc.lastRejection'))
        if (previous && now - previous < 60_000) {
          sessionStorage.setItem(manualRetryUntilKey, String(now + 60_000))
          setSignInFailed(true)
        }
        sessionStorage.setItem('taramisu.oidc.lastRejection', String(now))
      }
      settle(outcome)
      return outcome.kind === 'login' && outcome.login.tokens.accessToken !== rejectedAccessToken
    },
    [renewOnce, revokeOrphan, settle],
  )

  /** The access token for a request; renewed first if it is about to expire, as after the laptop slept. */
  const getAccessToken = useCallback(async () => {
    const current = tokensRef.current
    if (!current) return null
    if (!current.refreshToken || current.expiresAt - Date.now() > FRESH_MARGIN_MS) return current.accessToken
    const generation = generationRef.current
    const outcome = await renewOnce(current.accessToken)
    revokeOrphan(outcome)
    if (generationRef.current === generation) settle(outcome)
    return tokensRef.current?.accessToken ?? null
  }, [renewOnce, revokeOrphan, settle])

  const signOut = useCallback(
    async (options?: SignOutOptions) => {
      generationRef.current += 1
      loginId.current = undefined
      setDataSession(value => value + 1)
      setEndingSession(!options?.localOnly)
      const local = tokensRef.current
      tokensRef.current = null
      setTokens(null)
      setUser(null)
      setRetries(0)

      // Cleared at once, so the other tabs sign out right away. A renewal running in another tab sees the login gone
      // afterwards and revokes its new refresh token.
      const stored = readLogin()
      clearLogin()
      const refreshToken = stored?.tokens.refreshToken ?? local?.refreshToken
      await Promise.all([
        refreshToken ? revokeQuietly(refreshToken) : undefined,
        // That renewal may also have stored this login again between the read and the clear above; it is done once the
        // lock is free, so clear and revoke once more then. A newer sign-in has another ID and stays.
        stored &&
          Promise.race([
            withLoginLock(locks, async () => {
              const recreated = readLogin()
              if (!recreated || recreated.id !== stored.id) return
              clearLogin()
              if (recreated.tokens.refreshToken) await revokeQuietly(recreated.tokens.refreshToken)
            }).catch(() => undefined),
            new Promise((resolve) => setTimeout(resolve, REVOKE_TIMEOUT_MS)),
          ]),
      ])

      if (!options?.localOnly) {
        const url = buildEndSessionUrl(
          oidcConfig,
          stored?.tokens.idToken ?? local?.idToken,
          options?.postLogoutRedirectUri,
        )
        onNavigateExternal(url)
      }
    },
    [locks, oidcConfig, onNavigateExternal, revokeQuietly],
  )

  const accessToken = tokens?.accessToken ?? null

  const signIn = useCallback(
    async (returnTo = '/projects') => {
      const url = await buildAuthorizationUrl(returnTo, oidcConfig)
      onNavigateExternal(url)
    },
    [oidcConfig, onNavigateExternal],
  )

  // Its tokens are not reused: an old tab that was not reloaded may still renew them. Without a password while the
  // Authentik session lasts.
  const legacyHandledRef = useRef(false)
  useEffect(() => {
    if (!start.legacyRedirect || legacyHandledRef.current) return
    legacyHandledRef.current = true
    void signIn(currentPath())
  }, [signIn, start])

  const completeCallback = useCallback(
    async (searchParams: URLSearchParams): Promise<string> => {
      generationRef.current += 1
      const generation = generationRef.current
      const { tokens: exchanged, returnTo } = await exchangeAuthorizationCode(
        searchParams,
        oidcConfig,
        fetchImpl,
      )
      if (generationRef.current !== generation) {
        // Signed out meanwhile (in another tab, say): this login must not stay valid unused.
        if (exchanged.refreshToken) void revokeQuietly(exchanged.refreshToken)
        return returnTo
      }
      const sealed = exchanged.refreshToken ? await sealRefreshToken(exchanged.refreshToken) : null
      const login: StoredLogin = {
        id: generateRandomString(16),
        tokens: { ...exchanged, refreshToken: sealed },
        renewedAt: Date.now(),
      }
      // Replaces a login another tab may have signed in with meantime; that one is revoked, the tabs take this one.
      let saved: { replaced: StoredLogin | null } | null
      try {
        saved = await withLoginLock(locks, async () => {
          // Checked again under the lock: a sign-out while this waited for it must not be undone by storing this login.
          if (generationRef.current !== generation) return null
          const replaced = readLogin()
          writeLogin(login)
          return { replaced }
        })
      } catch (error) {
        // The lock stayed taken (a frozen tab, say). Not stored, this login must not stay valid unused either.
        if (exchanged.refreshToken) void revokeQuietly(exchanged.refreshToken)
        throw error
      }
      if (!saved) {
        if (exchanged.refreshToken) void revokeQuietly(exchanged.refreshToken)
        return returnTo
      }
      if (saved.replaced?.tokens.refreshToken) void revokeQuietly(saved.replaced.tokens.refreshToken)
      if (generationRef.current !== generation) {
        return returnTo
      }
      setRetries(0)
      setSignInFailed(false)
      sessionStorage.removeItem(manualRetryUntilKey)
      apply(login)
      const initialUser = deriveUserFromTokens(exchanged)

      // A 401 here is no reason to sign out: the claims of the token suffice until /api/v1/me answers.
      const callbackClient = createApiClient({ baseUrl: apiBaseUrl, getToken: () => exchanged.accessToken })

      let rejected = false
      try {
        const { data, response } = await callbackClient.GET('/api/v1/me')
        if (response.status === 401 && !exchanged.refreshToken && readLogin()?.id === login.id) {
          clearLogin()
          apply(null)
          rejected = true
        }
        // Another tab may have signed in as someone else meanwhile.
        if (data && generationRef.current === generation && tokensRef.current?.accessToken === exchanged.accessToken) {
          await withLoginLock(locks, async () => {
            const stored = readLogin()
            if (stored?.id === login.id) writeLogin({ ...stored, userId: data.id })
          })
          setUser({
            id: data.id,
            sub: data.subject,
            name: data.name || initialUser?.name || data.subject,
            email: data.email || initialUser?.email || '',
          })
        }
      } catch {
        // Keep claims parsed from the JWT if /api/v1/me is temporarily unreachable
      }

      if (rejected) throw new Error('Login rejected')
      return returnTo
    },
    [apiBaseUrl, apply, fetchImpl, locks, oidcConfig, revokeQuietly],
  )

  const value = useMemo<AuthContextValue>(
    () => ({
      dataSession,
      signedOutInAnotherTab,
      status: endingSession ? 'signing-out' : tokens ? (expired ? 'refreshing' : 'authenticated') : signInFailed ? 'sign-in-failed' : 'unauthenticated',
      user,
      accessToken,
      getAccessToken,
      signIn,
      signOut,
      completeCallback,
      recoverSession,
    }),
    [signedOutInAnotherTab, expired, signInFailed, dataSession, endingSession, accessToken, completeCallback, getAccessToken, recoverSession, signIn, signOut, tokens, user],
  )

  return <AuthContext.Provider value={value}>{start.legacyRedirect ? null : children}</AuthContext.Provider>
}
