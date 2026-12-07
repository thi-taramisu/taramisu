import { useCallback, useEffect, useMemo, useRef, useState, type ReactNode } from 'react'
import { createApiClient } from '@/api/client'
import {
  buildAuthorizationUrl,
  buildEndSessionUrl,
  clearStoredSession,
  exchangeAuthorizationCode,
  getOidcConfig,
  loadStoredSession,
  parseJwtClaims,
  refreshAccessToken,
  revokeToken,
  saveStoredSession,
  type OidcConfig,
  type StoredSession,
  type TokenSet,
} from './oidc'
import {
  AuthContext,
  type AuthContextValue,
  type AuthenticatedUser,
  type SignOutOptions,
} from './useAuth'

export interface AuthProviderProps {
  children: ReactNode
  initialTokens?: TokenSet | null
  config?: OidcConfig
  apiBaseUrl?: string
  fetchImpl?: typeof fetch
  onNavigateExternal?: (url: string) => void
}

const manualRetryUntilKey = 'taramisu.oidc.manualRetryUntil'
const requiresManualRetry = () => Number(sessionStorage.getItem(manualRetryUntilKey)) > Date.now()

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

export function AuthProvider({
  children,
  initialTokens,
  config,
  apiBaseUrl,
  fetchImpl = fetch,
  onNavigateExternal = defaultNavigateExternal,
}: AuthProviderProps) {
  const oidcConfig = useMemo(() => config ?? getOidcConfig(), [config])
  const sessionGenerationRef = useRef(0)
  const [signInFailed, setSignInFailed] = useState(requiresManualRetry)
  const [endingSession, setEndingSession] = useState(false)
  const initialSession = useMemo<StoredSession | null>(() => {
    if (initialTokens !== undefined) {
      return initialTokens ? { tokens: initialTokens, loginId: crypto.randomUUID() } : null
    }
    return loadStoredSession()
  }, [initialTokens])
  const [restoringSession, setRestoringSession] = useState(() =>
    Boolean(initialSession?.tokens && initialSession.tokens.expiresAt <= Date.now()),
  )
  const [tokens, setTokenState] = useState<TokenSet | null>(() => initialSession?.tokens ?? null)
  const currentTokensRef = useRef(tokens)
  const loginId = useRef(initialSession?.loginId)
  const refreshingTokens = useRef<TokenSet | null>(null)
  const rescheduleRefresh = useRef<(() => void) | null>(null)
  const [dataSession, setDataSession] = useState(0)
  const setTokens = useCallback((next: TokenSet | null) => {
    currentTokensRef.current = next
    setTokenState(next)
  }, [])
  const [user, setUser] = useState<AuthenticatedUser | null>(() =>
    deriveUserFromTokens(initialSession?.tokens ?? null, initialSession?.userId),
  )

  useEffect(() => {
    // Another document in this tab may have signed in or out while this one was cached.
    const resume = (event: PageTransitionEvent) => {
      if (!event.persisted) return
      const restored = loadStoredSession()
      const current = currentTokensRef.current
      setEndingSession(false)
      setSignInFailed(!restored && requiresManualRetry())
      const sameLogin = restored?.loginId === loginId.current
      if (sameLogin && current && restored && current.accessToken === restored.tokens.accessToken &&
        current.refreshToken === restored.tokens.refreshToken && current.expiresAt === restored.tokens.expiresAt) {
        setRestoringSession(current.expiresAt <= Date.now())
        rescheduleRefresh.current?.()
        return
      }
      sessionGenerationRef.current += 1
      if (!sameLogin) setDataSession(previous => previous + 1)
      loginId.current = restored?.loginId
      setRestoringSession(Boolean(restored?.tokens && restored.tokens.expiresAt <= Date.now()))
      setTokens(restored?.tokens ?? null)
      setUser(deriveUserFromTokens(restored?.tokens ?? null, restored?.userId))
    }
    window.addEventListener('pageshow', resume)
    return () => window.removeEventListener('pageshow', resume)
  }, [setTokens])

  const signOut = useCallback(
    async (options?: SignOutOptions) => {
      if (options?.rejectedToken !== undefined && options.rejectedToken !== currentTokensRef.current?.accessToken) return
      if (options?.rejectedToken && refreshingTokens.current === currentTokensRef.current) return
      if (options?.rejectedToken) {
        // A fresh login can pass /me but still be rejected by an application endpoint.
        // On consecutive rejections let the user retry instead of looping through SSO.
        const key = 'taramisu.oidc.lastRejection'
        const previous = Number(sessionStorage.getItem(key))
        const now = Date.now()
        const repeated = previous > 0 && now - previous < 60_000
        setSignInFailed(repeated)
        if (repeated) sessionStorage.setItem(manualRetryUntilKey, String(now + 60_000))
        sessionStorage.setItem(key, String(now))
      } else {
        setSignInFailed(false)
      }
      if (!options?.localOnly) setEndingSession(true)
      sessionGenerationRef.current += 1
      const generation = sessionGenerationRef.current
      const currentTokens = currentTokensRef.current
      setDataSession(previous => previous + 1)

      loginId.current = undefined
      clearStoredSession()
      setRestoringSession(false)
      setTokens(null)
      setUser(null)

      if (currentTokens?.refreshToken) {
        try {
          await Promise.race([
            revokeToken(currentTokens.refreshToken, oidcConfig, fetchImpl),
            new Promise((_, reject) => setTimeout(() => reject(new Error('timeout')), 2000)),
          ])
        } catch {
          // Best-effort remote revocation: network errors or timeouts must not prevent sign-out or redirect.
        }
      }

      if (!options?.localOnly && sessionGenerationRef.current === generation) {
        try {
          const url = buildEndSessionUrl(
            oidcConfig,
            currentTokens?.idToken,
            options?.postLogoutRedirectUri,
          )
          onNavigateExternal(url)
        } catch {
          setSignInFailed(true)
          setEndingSession(false)
        }
      }
    },
    [fetchImpl, oidcConfig, onNavigateExternal, setTokens],
  )

  const accessToken = tokens?.accessToken ?? null

  const signIn = useCallback(
    async (returnTo = '/projects') => {
      // Let the explicit end-session redirect finish before starting another login.
      if (endingSession) return
      const generation = sessionGenerationRef.current
      const url = await buildAuthorizationUrl(returnTo, oidcConfig)
      if (sessionGenerationRef.current === generation) onNavigateExternal(url)
    },
    [endingSession, oidcConfig, onNavigateExternal],
  )

  const completeCallback = useCallback(
    async (searchParams: URLSearchParams): Promise<string> => {
      sessionGenerationRef.current += 1
      const generation = sessionGenerationRef.current
      const { tokens: exchanged, returnTo } = await exchangeAuthorizationCode(
        searchParams,
        oidcConfig,
        fetchImpl,
      )
      if (sessionGenerationRef.current !== generation) {
        return returnTo
      }
      setRestoringSession(false)
      sessionStorage.removeItem(manualRetryUntilKey)
      const callbackLogin = crypto.randomUUID()
      loginId.current = callbackLogin
      setSignInFailed(false)
      setDataSession(previous => previous + 1)
      setTokens(exchanged)
      const initialUser = deriveUserFromTokens(exchanged)
      saveStoredSession(exchanged, callbackLogin)
      setUser(initialUser)

      const callbackClient = createApiClient({
        baseUrl: apiBaseUrl,
        getToken: () => exchanged.accessToken,
        onUnauthorized: () => {
          void signOut({ localOnly: true, rejectedToken: exchanged.accessToken })
        },
      })

      try {
        const { data } = await callbackClient.GET('/api/v1/me')
        if (data && sessionGenerationRef.current === generation && currentTokensRef.current?.accessToken === exchanged.accessToken) {
          saveStoredSession(exchanged, callbackLogin, data.id)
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

      if (sessionGenerationRef.current !== generation && !loadStoredSession()) {
        throw new Error('Session rejected during sign-in')
      }
      return returnTo
    },
    [apiBaseUrl, fetchImpl, oidcConfig, setTokens, signOut],
  )

  useEffect(() => {
    if (!tokens) return undefined

    const currentGeneration = sessionGenerationRef.current
    const refreshLeadMs = tokens.refreshToken ? 60_000 : 0
    let cancelled = false
    let refreshing = false
    let timer: number | undefined
    let expiryTimer: number | undefined
    const refresh = async () => {
      if (cancelled || sessionGenerationRef.current !== currentGeneration) return
      if (!tokens.refreshToken) {
        void signOut({ localOnly: true })
        return
      }
      refreshing = true
      refreshingTokens.current = tokens
      try {
        const next = await refreshAccessToken(tokens.refreshToken, oidcConfig, fetchImpl)
        if (cancelled || sessionGenerationRef.current !== currentGeneration) {
          return
        }
        window.clearTimeout(expiryTimer)
        setRestoringSession(false)
        setTokens(next)
        const userId = loadStoredSession()?.userId
        if (loginId.current) saveStoredSession(next, loginId.current, userId)
        setUser(deriveUserFromTokens(next, userId))
      } catch {
        if (!cancelled && sessionGenerationRef.current === currentGeneration) {
          void signOut({ localOnly: true })
        }
      }
    }
    const schedule = () => {
      window.clearTimeout(timer)
      window.clearTimeout(expiryTimer)
      const remaining = Math.max(0, tokens.expiresAt - Date.now())
      if (tokens.refreshToken && remaining === 0) setRestoringSession(true)
      if (tokens.refreshToken && remaining > 0) {
        expiryTimer = window.setTimeout(() => {
          if (!cancelled && sessionGenerationRef.current === currentGeneration) setRestoringSession(true)
        }, remaining)
      }
      if (!refreshing) timer = window.setTimeout(refresh, Math.max(0, remaining - refreshLeadMs))
    }
    rescheduleRefresh.current = schedule
    schedule()
    return () => {
      rescheduleRefresh.current = null
      cancelled = true
      if (refreshingTokens.current === tokens) refreshingTokens.current = null
      window.clearTimeout(timer)
      window.clearTimeout(expiryTimer)
    }
  }, [fetchImpl, oidcConfig, setTokens, signOut, tokens])

  const value = useMemo<AuthContextValue>(
    () => ({
      status: endingSession ? 'signing-out'
        : !tokens ? (signInFailed ? 'sign-in-failed' : 'unauthenticated')
          : restoringSession ? 'refreshing' : 'authenticated',
      user,
      dataSession,
      accessToken,
      signIn,
      signOut,
      completeCallback,
    }),
    [accessToken, completeCallback, dataSession, endingSession, restoringSession, signIn, signInFailed, signOut, tokens, user],
  )

  return <AuthContext.Provider value={value}>{children}</AuthContext.Provider>
}
