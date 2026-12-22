import { test as base, expect } from '@playwright/test'

// UI tests use mock APIs and do not run an identity provider.
export const test = base.extend({
  page: async ({ page }, run) => {
    await page.route('**/api/v1/assistant', route =>
      route.fulfill({ json: { enabled: false } }),
    )
    await page.route(/\/api\/v1\/projects$/, route =>
      route.request().method() === 'GET' ? route.fulfill({ json: [] }) : route.fallback(),
    )
    // Tests without attachment fixtures start with no files. Specific tests can override this route.
    await page.route(/\/api\/v1\/projects\/[^/]+(?:\/(?:item-definitions|assets|damage-scenarios|threat-scenarios|attack-paths)\/[^/]+)?\/attachments(?:\?.*)?$/, route =>
      route.request().method() === 'GET' ? route.fulfill({ json: [] }) : route.fallback(),
    )
    await page.addInitScript(() => {
      sessionStorage.setItem('taramisu.e2e.fixtures', 'yes')
      const name = location.protocol === 'https:' ? '__Host-taramisu_browser_session' : 'taramisu_browser_session'
      document.cookie = `${name}=e2e; Path=/; SameSite=Strict${location.protocol === 'https:' ? '; Secure' : ''}`
      localStorage.setItem('taramisu.oidc.login', JSON.stringify({
        id: 'e2e', renewedAt: Date.now(),
        tokens: {
          accessToken: 'e2e-session',
          refreshToken: null,
          idToken: null,
          expiresAt: Date.now() + 3_600_000,
        },
      }))
    })
    await run(page)
  },
})

export { expect }
