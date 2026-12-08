import type { TokenSet } from '@/auth/oidc'
import { markBrowserSession, writeLogin } from '@/auth/sharedLogin'

/** Signs the browser in as the app would after a login, so a rendered app starts signed in. */
export function storeLogin(tokens: Partial<TokenSet> & Pick<TokenSet, 'accessToken' | 'expiresAt'>, userId?: string) {
  markBrowserSession()
  writeLogin({ id: 'test-login', tokens: { refreshToken: null, idToken: null, ...tokens }, userId, renewedAt: Date.now() })
}
