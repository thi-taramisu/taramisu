import { expect, test } from './fixtures.js'

test.describe('Item definition page', () => {
  test('shows the saved item definition', async ({ page }) => {
    await page.goto('/projects/headlamp/items/i-01')
    await expect(page.getByRole('heading', { name: 'Headlamp system', exact: true })).toBeVisible()
    await expect(page.getByRole('textbox', { name: /boundary/i })).toHaveValue(/Body control ECU/i)
    await expect(page.getByRole('textbox', { name: /functions/i })).toHaveValue(/Switch low and high beam/i)
  })

  test('returns a not-found page for unknown routes', async ({ page }) => {
    await page.goto('/unknown-route')
    await expect(page).toHaveURL(/\/unknown-route$/)
    await expect(page.getByRole('heading', { name: 'Page not found' })).toBeVisible()
  })
})
