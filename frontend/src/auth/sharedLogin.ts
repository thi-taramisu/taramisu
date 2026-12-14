import type { TokenSet } from './oidc'

/**
 * One login per browser, shared by all tabs of the app, so a new, duplicated or reloaded tab is signed in at once and
 * signing in or out in one tab applies to all of them.
 *
 * Authentik rotates the refresh token on every renewal and ends the whole login when a replaced refresh token is used
 * again. So every change of the login runs under one Web Lock, and a tab that wants to renew reads the stored login
 * under it first: if another tab has renewed in the meantime, it takes that tab's tokens instead of renewing again.
 *
 * Like Authentik's own session cookie, the login ends with the browser. A cookie without an expiry date holds a key
 * for the running browser session, and the stored refresh token is encrypted with it: once the browser has dropped the
 * cookie, a refresh token left in localStorage is useless, and the app drops the stored login. This protects a login
 * left on disk, not one read by a script running on the page: such a script can read the cookie as well, and the
 * short-lived access token is stored as it is.
 */

export interface StoredLogin {
  /** Set at sign-in and kept through renewals, to tell this login from one that replaced it. */
  id: string
  /** The refresh token in `tokens` is sealed (see `sealRefreshToken`). */
  tokens: TokenSet
  userId?: string
  /** When this browser last got new tokens, to tell a token the API rejects from one that has just expired. */
  renewedAt: number
  /** When a tab last sent the refresh token without getting an answer, so the next tab waits instead of resending it. */
  attemptedAt?: number
}

export const LOGIN_KEY = 'taramisu.oidc.login'
/** Per-tab logins of earlier versions; dropped on load (see `takeLegacySession`). */
const LEGACY_SESSION_KEY = 'taramisu.oidc.session'
const LOCK_NAME = 'taramisu.oidc.login'
const SEALED_PREFIX = 'sealed:'
// Longer than a renewal may take (TOKEN_REQUEST_TIMEOUT_MS), so only a tab that hangs makes the others give up.
const LOCK_WAIT_MS = 20_000

type Locks = Pick<LockManager, 'request'>

export function defaultLocks(): Locks | null {
  return typeof navigator !== 'undefined' && navigator.locks ? navigator.locks : null
}

/**
 * Runs fn while no other tab changes the login, and rejects if the lock stays taken too long (a frozen tab). Browsers
 * lack Web Locks only on insecure origins, where sign-in fails anyway (PKCE needs crypto.subtle); fn then runs
 * unguarded.
 */
export function withLoginLock<T>(locks: Locks | null, fn: () => Promise<T>): Promise<T> {
  if (!locks) return fn()
  return locks.request(LOCK_NAME, { signal: AbortSignal.timeout(LOCK_WAIT_MS) }, fn) as Promise<T>
}

export function readLogin(): StoredLogin | null {
  const raw = localStorage.getItem(LOGIN_KEY)
  if (!raw) return null
  try {
    const parsed = JSON.parse(raw) as Partial<StoredLogin>
    const tokens = parsed.tokens
    if (
      !tokens ||
      typeof tokens.accessToken !== 'string' ||
      !tokens.accessToken ||
      typeof tokens.expiresAt !== 'number'
    ) {
      return null
    }
    return {
      id: typeof parsed.id === 'string' ? parsed.id : '',
      tokens: {
        accessToken: tokens.accessToken,
        refreshToken: typeof tokens.refreshToken === 'string' ? tokens.refreshToken : null,
        idToken: typeof tokens.idToken === 'string' ? tokens.idToken : null,
        expiresAt: tokens.expiresAt,
      },
      userId: typeof parsed.userId === 'string' ? parsed.userId : undefined,
      renewedAt: typeof parsed.renewedAt === 'number' ? parsed.renewedAt : 0,
      attemptedAt: typeof parsed.attemptedAt === 'number' ? parsed.attemptedAt : undefined,
    }
  } catch {
    return null
  }
}

export function writeLogin(login: StoredLogin): void {
  localStorage.setItem(LOGIN_KEY, JSON.stringify(login))
}

export function clearLogin(): void {
  localStorage.removeItem(LOGIN_KEY)
}

// `__Host-` keeps a related subdomain from setting it; browsers allow that prefix only on https.
function cookieName(): string {
  return window.location.protocol === 'https:' ? '__Host-taramisu_browser_session' : 'taramisu_browser_session'
}

function browserSessionKey(): string | null {
  const prefix = `${cookieName()}=`
  const cookie = document.cookie.split(';').map((part) => part.trim()).find((part) => part.startsWith(prefix))
  const value = cookie?.slice(prefix.length)
  return value || null
}

function toBase64(bytes: Uint8Array): string {
  return btoa(String.fromCharCode(...bytes))
}

function fromBase64(text: string): Uint8Array<ArrayBuffer> {
  return Uint8Array.from(atob(text), (char) => char.charCodeAt(0))
}

/** Starts a browser session with a new key; the cookie has no expiry date, so the browser drops it when it closes. */
export function markBrowserSession(): void {
  const secure = window.location.protocol === 'https:' ? '; Secure' : ''
  const key = toBase64(crypto.getRandomValues(new Uint8Array(32)))
  document.cookie = `${cookieName()}=${key}; Path=/; SameSite=Strict${secure}`
}

/** Ends the browser session, as closing the browser does (for tests). */
export function forgetBrowserSession(): void {
  document.cookie = `${cookieName()}=; Path=/; Max-Age=0`
}

async function sessionCryptoKey(): Promise<CryptoKey | null> {
  const raw = browserSessionKey()
  if (!raw) return null
  try {
    return await crypto.subtle.importKey('raw', fromBase64(raw), 'AES-GCM', false, ['encrypt', 'decrypt'])
  } catch {
    return null
  }
}

/** Encrypts a refresh token with the key of this browser session, before it goes to localStorage. */
export async function sealRefreshToken(refreshToken: string): Promise<string> {
  if (!browserSessionKey()) markBrowserSession()
  const key = await sessionCryptoKey()
  if (!key) throw new Error('No key for this browser session')
  const iv = crypto.getRandomValues(new Uint8Array(12))
  const sealed = await crypto.subtle.encrypt({ name: 'AES-GCM', iv }, key, new TextEncoder().encode(refreshToken))
  return `${SEALED_PREFIX}${toBase64(iv)}.${toBase64(new Uint8Array(sealed))}`
}

/** The refresh token for Authentik; null if it was sealed in an earlier browser session. Unsealed values (tests) pass. */
export async function openRefreshToken(stored: string): Promise<string | null> {
  if (!stored.startsWith(SEALED_PREFIX)) return stored
  const [iv, data] = stored.slice(SEALED_PREFIX.length).split('.')
  const key = await sessionCryptoKey()
  if (!key || !iv || !data) return null
  try {
    const plain = await crypto.subtle.decrypt({ name: 'AES-GCM', iv: fromBase64(iv) }, key, fromBase64(data))
    return new TextDecoder().decode(plain)
  } catch {
    return null
  }
}

/**
 * The stored login of this browser session, after dropping one left from an earlier browser session. Synchronous, so
 * the first render already knows whether the user is signed in.
 */
export function loginOfThisBrowserSession(): StoredLogin | null {
  // A cross-site frame can neither read the cookie nor sign in; it leaves the browser's login alone.
  if (window.top !== window.self) return null
  if (!browserSessionKey()) {
    // Cleared before marking: a tab starting at the same moment then either drops the login too or sees it removed.
    clearLogin()
    markBrowserSession()
  }
  const login = readLogin()
  if (!login) return null
  // Without a refresh token an expired login cannot be renewed.
  if (login.tokens.expiresAt <= Date.now() && !login.tokens.refreshToken) {
    clearLogin()
    return null
  }
  return login
}

/** True once per tab that still held a login of an earlier version, which signs in again instead of reusing it. */
export function takeLegacySession(): boolean {
  if (sessionStorage.getItem(LEGACY_SESSION_KEY) === null) return false
  sessionStorage.removeItem(LEGACY_SESSION_KEY)
  return true
}

/**
 * Calls onChange when another tab changed the login, and when the browser restores this page from its back/forward
 * cache, where it missed those changes.
 */
export function watchLogin(onChange: (restored: boolean) => void): () => void {
  const onStorage = (event: StorageEvent) => {
    if (event.key === LOGIN_KEY || event.key === null) onChange(false)
  }
  const onPageShow = (event: PageTransitionEvent) => {
    if (event.persisted) onChange(true)
  }
  window.addEventListener('storage', onStorage)
  window.addEventListener('pageshow', onPageShow)
  return () => {
    window.removeEventListener('storage', onStorage)
    window.removeEventListener('pageshow', onPageShow)
  }
}
