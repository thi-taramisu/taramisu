import { createContext, useContext } from 'react'
import { buildAuthorizationUrl } from './oidc'

export interface AuthenticatedUser {
  id?: string
  sub: string
  name: string
  email: string
}

export interface SignOutOptions {
  rejectedToken?: string
  localOnly?: boolean
  postLogoutRedirectUri?: string
}

export interface AuthContextValue {
  status: 'authenticated' | 'unauthenticated' | 'signing-out' | 'refreshing' | 'sign-in-failed'
  user: AuthenticatedUser | null
  signedOutInAnotherTab?: boolean
  dataSession: number
  accessToken: string | null
  /** The access token for a request at this moment, renewed first if it is about to expire. */
  getAccessToken: () => Promise<string | null>
  signIn: (returnTo?: string) => Promise<void>
  signOut: (options?: SignOutOptions) => Promise<void>
  completeCallback: (searchParams: URLSearchParams) => Promise<string>
  /**
   * Handles a 401 for the given access token: takes newer tokens of another tab or renews the login, and signs out
   * only if the login is no longer accepted. True if the user stays signed in with a different access token.
   */
  recoverSession: (rejectedAccessToken: string | null) => Promise<boolean>
}

export const defaultAuthContext: AuthContextValue = {
  status: 'unauthenticated',
  user: null,
  dataSession: 0,
  accessToken: null,
  getAccessToken: async () => null,
  async signIn(returnTo = '/projects') {
    const url = await buildAuthorizationUrl(returnTo)
    window.location.assign(url)
  },
  async signOut() {
    // No-op when rendered outside AuthProvider
  },
  async completeCallback() {
    return '/projects'
  },
  async recoverSession() {
    return false
  },
}

export const AuthContext = createContext<AuthContextValue>(defaultAuthContext)

export function useAuth(): AuthContextValue {
  return useContext(AuthContext)
}

