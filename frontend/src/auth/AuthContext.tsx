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
  const [endingSession, setEndingSession] = useState(false)
  const initialSession = useMemo<StoredSession | null>(() => {
    if (initialTokens !== undefined) {
      return initialTokens ? { tokens: initialTokens } : null
    }
    return loadStoredSession()
  }, [initialTokens])
  const [restoringSession, setRestoringSession] = useState(() =>
    Boolean(initialSession?.tokens && initialSession.tokens.expiresAt <= Date.now()),
  )
  const [tokens, setTokens] = useState<TokenSet | null>(() => initialSession?.tokens ?? null)
  const [user, setUser] = useState<AuthenticatedUser | null>(() =>
    deriveUserFromTokens(initialSession?.tokens ?? null, initialSession?.userId),
  )

  useEffect(() => {
    // Another document in this tab may have signed in or out while this one was cached.
    const resume = (event: PageTransitionEvent) => {
      if (!event.persisted) return
      sessionGenerationRef.current += 1
      const restored = loadStoredSession()
      setEndingSession(false)
      setRestoringSession(Boolean(restored?.tokens && restored.tokens.expiresAt <= Date.now()))
      setTokens(restored?.tokens ?? null)
      setUser(deriveUserFromTokens(restored?.tokens ?? null, restored?.userId))
    }
    window.addEventListener('pageshow', resume)
    return () => window.removeEventListener('pageshow', resume)
  }, [])

  const signOut = useCallback(
    async (options?: SignOutOptions) => {
      if (!options?.localOnly) setEndingSession(true)
      sessionGenerationRef.current += 1
      const currentTokens = tokens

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

      if (!options?.localOnly) {
        const url = buildEndSessionUrl(
          oidcConfig,
          currentTokens?.idToken,
          options?.postLogoutRedirectUri,
        )
        onNavigateExternal(url)
      }
    },
    [fetchImpl, oidcConfig, onNavigateExternal, tokens],
  )

  const accessToken = tokens?.accessToken ?? null

  const signIn = useCallback(
    async (returnTo = '/projects') => {
      // Let the explicit end-session redirect finish before starting another login.
      if (endingSession) return
      const url = await buildAuthorizationUrl(returnTo, oidcConfig)
      onNavigateExternal(url)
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
      setTokens(exchanged)
      const initialUser = deriveUserFromTokens(exchanged)
      saveStoredSession(exchanged)
      setUser(initialUser)

      const callbackClient = createApiClient({
        baseUrl: apiBaseUrl,
        getToken: () => exchanged.accessToken,
        onUnauthorized: () => {
          const storedToken = loadStoredSession()?.tokens.accessToken
          if (sessionGenerationRef.current === generation || storedToken === exchanged.accessToken) {
            void signOut({ localOnly: true })
          }
        },
      })

      try {
        const { data } = await callbackClient.GET('/api/v1/me')
        if (data && sessionGenerationRef.current === generation) {
          saveStoredSession(exchanged, data.id)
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
    [apiBaseUrl, fetchImpl, oidcConfig, signOut],
  )

  useEffect(() => {
    if (!tokens) return undefined

    const currentGeneration = sessionGenerationRef.current
    const refreshLeadMs = tokens.refreshToken ? 60_000 : 0
    const delayMs = Math.max(0, tokens.expiresAt - Date.now() - refreshLeadMs)
    let cancelled = false
    // Refresh may outlast the access token; stop rendering protected routes at its deadline.
    const expiryTimer = tokens.refreshToken ? window.setTimeout(() => {
      if (!cancelled && sessionGenerationRef.current === currentGeneration) {
        setRestoringSession(true)
      }
    }, Math.max(0, tokens.expiresAt - Date.now())) : undefined

    const timer = window.setTimeout(async () => {
      if (cancelled || sessionGenerationRef.current !== currentGeneration) return
      if (!tokens.refreshToken) {
        void signOut({ localOnly: true })
        return
      }
      try {
        const next = await refreshAccessToken(tokens.refreshToken, oidcConfig, fetchImpl)
        if (cancelled || sessionGenerationRef.current !== currentGeneration) {
          return
        }
        window.clearTimeout(expiryTimer)
        setRestoringSession(false)
        setTokens(next)
        setUser((prev) => {
          if (cancelled || sessionGenerationRef.current !== currentGeneration) {
            return null
          }
          const derived = deriveUserFromTokens(next, prev?.id)
          saveStoredSession(next, prev?.id)
          return derived ?? prev
        })
      } catch {
        if (!cancelled && sessionGenerationRef.current === currentGeneration) {
          void signOut({ localOnly: true })
        }
      }
    }, delayMs)

    return () => {
      cancelled = true
      window.clearTimeout(timer)
      window.clearTimeout(expiryTimer)
    }
  }, [fetchImpl, oidcConfig, signOut, tokens])

  const value = useMemo<AuthContextValue>(
    () => ({
      status: endingSession ? 'signing-out'
        : !tokens ? 'unauthenticated'
          : restoringSession ? 'refreshing' : 'authenticated',
      user,
      accessToken,
      signIn,
      signOut,
      completeCallback,
    }),
    [accessToken, completeCallback, endingSession, restoringSession, signIn, signOut, tokens, user],
  )

  return <AuthContext.Provider value={value}>{children}</AuthContext.Provider>
}
