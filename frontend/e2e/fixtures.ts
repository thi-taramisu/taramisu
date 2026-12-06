import { test as base, expect } from '@playwright/test'

// UI tests use mock APIs and do not run an identity provider.
export const test = base.extend({
  page: async ({ page }, run) => {
    await page.route('**/api/v1/assistant', route =>
      route.fulfill({ json: { enabled: false } }),
    )
    await page.addInitScript(() => {
      sessionStorage.setItem('taramisu.oidc.session', JSON.stringify({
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
