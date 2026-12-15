/// <reference lib="dom" />
import { expect, test, type BrowserContext, type Page } from '@playwright/test'

// Runs against the provisioned stack (deploy/dev.sh) with the dev user's password from iam/.env.
test.skip(
  !process.env.AUTHENTIK_THEME_TEST_URL || !process.env.DEV_PASSWORD,
  'Requires a provisioned Authentik stack and DEV_PASSWORD',
)

const LOGIN_KEY = 'taramisu.oidc.login'
// Authentik accepts a replaced refresh token again for 30 seconds before it ends the whole login.
const PAST_REUSE_GRACE_MS = 31_000

interface StoredLogin {
  tokens: { accessToken: string; refreshToken: string; expiresAt: number }
  renewedAt: number
}

async function storedLogin(page: Page): Promise<StoredLogin | null> {
  return page.evaluate((key) => {
    const raw = localStorage.getItem(key)
    return raw ? (JSON.parse(raw) as StoredLogin) : null
  }, LOGIN_KEY)
}

async function changeStoredLogin(page: Page, change: (login: StoredLogin) => void) {
  const login = (await storedLogin(page))!
  change(login)
  await page.evaluate(([key, value]) => localStorage.setItem(key, value), [LOGIN_KEY, JSON.stringify(login)] as const)
}

const accountButton = (page: Page) => page.getByRole('banner').locator('button[aria-haspopup="dialog"][title]')
async function signOut(page: Page) {
  await accountButton(page).click()
  await page.getByRole('button', { name: 'Sign out', exact: true }).click()
}
const signInButton = (page: Page) => page.getByRole('main').getByRole('button', { name: 'Sign in', exact: true })

async function enterPassword(page: Page) {
  await page.getByRole('textbox', { name: 'Email or Username' }).fill('dev')
  await page.getByRole('button', { name: 'Log in', exact: true }).click()
  const password = page.getByRole('textbox', { name: 'Password' })
  await password.fill(process.env.DEV_PASSWORD!)
  await password.press('Enter')
}

async function signInAsDev(page: Page) {
  await page.goto('/projects')
  await enterPassword(page)
  await expect(accountButton(page)).toBeVisible()
}

/** Counts the renewals and the sign-in redirects of all tabs of a browser. */
function watchAuthentik(context: BrowserContext) {
  const seen = { renewals: 0, authorizations: 0 }
  context.on('request', (request) => {
    const url = request.url()
    if (url.includes('/application/o/token/') && request.postData()?.includes('grant_type=refresh_token')) {
      seen.renewals += 1
    }
    if (url.includes('/application/o/authorize/')) seen.authorizations += 1
  })
  return seen
}

/** The API accepts the tab's current access token. */
async function expectApiAccepts(page: Page) {
  const status = await page.evaluate(async (key) => {
    const login = JSON.parse(localStorage.getItem(key)!) as StoredLogin
    const response = await fetch('/api/v1/me', { headers: { Authorization: `Bearer ${login.tokens.accessToken}` } })
    return response.status
  }, LOGIN_KEY)
  expect(status).toBe(200)
}

/** Makes the login due, as a minute before the access token expires, and reloads the tabs so they notice at once. */
async function renewInTabs(pages: Page[]) {
  const before = (await storedLogin(pages[0]!))!.tokens.refreshToken
  await changeStoredLogin(pages[0]!, (login) => {
    login.tokens.expiresAt = Date.now() + 61_000
  })
  await Promise.all(pages.map((page) => page.reload()))
  await expect.poll(async () => (await storedLogin(pages[0]!))?.tokens.refreshToken, {
    message: 'the login was not renewed',
    timeout: 15_000,
  }).not.toBe(before)
}

test('new and duplicated tabs share the login, and renewing it in several tabs signs nobody out', async ({ page, context }) => {
  test.setTimeout(120_000)
  await signInAsDev(page)
  const seen = watchAuthentik(context)

  const newTab = await context.newPage()
  await newTab.goto('/projects')
  await expect(accountButton(newTab)).toBeVisible()
  // Browsers copy sessionStorage into a duplicated tab before its page starts; do the same once.
  const copy = await page.evaluate(() => JSON.stringify(Object.fromEntries(Object.entries(sessionStorage))))
  const duplicate = await context.newPage()
  await duplicate.addInitScript((entries) => {
    if (sessionStorage.getItem('e2e.copied')) return
    sessionStorage.setItem('e2e.copied', '1')
    for (const [key, value] of Object.entries(JSON.parse(entries) as Record<string, string>)) sessionStorage.setItem(key, value)
  }, copy)
  await duplicate.goto(page.url())
  await expect(accountButton(duplicate)).toBeVisible()
  const tabs = [page, newTab, duplicate]

  // All three are due at once; Authentik would end the login if two of them renewed with the same token.
  await renewInTabs(tabs)
  await page.waitForTimeout(PAST_REUSE_GRACE_MS)
  await renewInTabs(tabs)

  for (const tab of tabs) {
    await expect(accountButton(tab)).toBeVisible()
    await expectApiAccepts(tab)
  }
  expect(seen.renewals).toBe(2)
  expect(seen.authorizations).toBe(0)
})

test('signing out in one tab signs out every tab and Authentik, and signing in again in one signs in every tab', async ({ page, context }) => {
  await signInAsDev(page)
  const other = await context.newPage()
  await other.goto('/projects')
  await expect(accountButton(other)).toBeVisible()

  await signOut(page)

  await expect(signInButton(other)).toBeVisible()
  expect(await storedLogin(other)).toBeNull()

  // Authentik's own session ends as well, once the signing-out tab has reached Authentik, so signing in again asks
  // for the password.
  await expect
    .poll(async () => (await context.request.get('/auth/api/v3/core/users/me/', { failOnStatusCode: false })).status(), {
      // Revoking the token may take up to 2 seconds before the tab loads Authentik's logout.
      timeout: 15_000,
    })
    .toBe(403)
  await expect(page).toHaveURL(/\/signed-out$/)
  await signInButton(other).click()
  await expect(other.getByRole('textbox', { name: 'Email or Username' })).toBeVisible()
  await enterPassword(other)
  await expect(accountButton(other)).toBeVisible()
  await page.goto('/projects')
  await expect(accountButton(page)).toBeVisible()
  const watching = await context.newPage()
  await watching.goto('/projects')
  await signOut(other)
  await expect(signInButton(watching)).toBeVisible()
})

test('a signed-out tab follows a sign-in in another tab without reloading', async ({ page, context }) => {
  await signInAsDev(page)
  const signingIn = await context.newPage()

  await signingIn.goto('/projects')
  await signOut(signingIn)
  await expect(signInButton(page)).toBeVisible()
  await expect(signingIn).toHaveURL(/\/signed-out$/)
  await signInAsDev(signingIn)

  await expect(accountButton(page)).toBeVisible()
})

test('a reload keeps the login, a restarted browser starts signed out, and a restored browser session keeps it', async ({ page, context, browser }) => {
  await signInAsDev(page)
  const seen = watchAuthentik(context)
  const before = (await storedLogin(page))!.tokens.refreshToken

  await page.reload()
  await expect(accountButton(page)).toBeVisible()
  expect((await storedLogin(page))?.tokens.refreshToken).toBe(before)
  expect(seen.authorizations).toBe(0)

  const state = await context.storageState()
  // Closing the browser drops cookies without an expiry date, Authentik's session cookie among them.
  const restarted = await browser.newContext({
    storageState: { ...state, cookies: state.cookies.filter((cookie) => cookie.expires !== -1) },
  })
  const afterRestart = await restarted.newPage()
  await afterRestart.goto('/projects')
  await expect(afterRestart.getByRole('textbox', { name: 'Email or Username' })).toBeVisible()
  expect(await storedLogin(afterRestart)).toBeNull()
  await restarted.close()

  // Browsers set to continue where they left off keep session cookies, Authentik's and this one alike.
  const restored = await browser.newContext({ storageState: state })
  const afterRestore = await restored.newPage()
  await afterRestore.goto('/projects')
  await expect(accountButton(afterRestore)).toBeVisible()
  await restored.close()
})

test('an access token the API rejects is renewed instead of signing out', async ({ page, context }) => {
  await signInAsDev(page)
  const seen = watchAuthentik(context)
  // A token the API no longer accepts although it looks valid here, as after a clock difference or a long sleep.
  await changeStoredLogin(page, (login) => {
    login.tokens.accessToken = `${login.tokens.accessToken.slice(0, -4)}AAAA`
    login.renewedAt = 0
  })

  await page.reload()

  await expect.poll(() => seen.renewals, { timeout: 15_000 }).toBe(1)
  // No further renewals: the new token is accepted.
  await page.waitForTimeout(3_000)
  expect(seen.renewals).toBe(1)
  await expect(accountButton(page)).toBeVisible()
  await expect(page.getByRole('main').getByRole('button', { name: 'Sign in' })).toHaveCount(0)
  await expectApiAccepts(page)
})

test('a renewal Authentik does not answer is tried again instead of signing out', async ({ page, context }) => {
  test.setTimeout(90_000)
  await signInAsDev(page)
  let refused = 0
  await context.route('**/application/o/token/', async (route) => {
    if (refused === 0 && route.request().postData()?.includes('grant_type=refresh_token')) {
      refused += 1
      await route.abort('connectionrefused')
      return
    }
    await route.continue()
  })
  const before = (await storedLogin(page))!.tokens.refreshToken
  await changeStoredLogin(page, (login) => {
    login.tokens.expiresAt = Date.now() + 61_000
  })

  await page.reload()

  await expect.poll(() => refused).toBe(1)
  await expect(accountButton(page)).toBeVisible()
  await expect.poll(async () => (await storedLogin(page))?.tokens.refreshToken, { timeout: 30_000 }).not.toBe(before)
  await expect(accountButton(page)).toBeVisible()
  await expectApiAccepts(page)
})

test('a tab that still holds a login of the per-tab version signs in again without a password', async ({ page, context }) => {
  // An open Authentik session, as the earlier sign-in of that tab left it.
  await page.goto('/auth/if/flow/default-authentication-flow/')
  await enterPassword(page)
  await page.waitForURL((url) => !url.pathname.includes('/flow/'))
  const legacyTab = await context.newPage()
  await legacyTab.addInitScript(() => {
    if (sessionStorage.getItem('e2e.legacy')) return
    sessionStorage.setItem('e2e.legacy', '1')
    sessionStorage.setItem('taramisu.oidc.session', JSON.stringify({ tokens: { accessToken: 'old', refreshToken: 'old', expiresAt: Date.now() + 60_000 } }))
  })

  await legacyTab.goto('/projects?view=legacy')

  await expect(accountButton(legacyTab)).toBeVisible()
  await expect(legacyTab).toHaveURL(/\/projects\?view=legacy$/)
  expect(await legacyTab.evaluate(() => sessionStorage.getItem('taramisu.oidc.session'))).toBeNull()
})
