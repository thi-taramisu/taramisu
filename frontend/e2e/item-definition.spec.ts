import { expect, test } from './fixtures.js'

test.describe('Item definition page', () => {
  test('shows the saved item definition', async ({ page }) => {
    await page.goto('/projects/headlamp/items/i-01')
    await expect(page.getByRole('heading', { name: /^Headlamp system\s*, Item IT-1$/ })).toBeVisible()
    await expect(page.getByRole('textbox', { name: /boundary/i })).toHaveValue(/Body control ECU/i)
    await expect(page.getByRole('textbox', { name: /functions/i })).toHaveValue(/Switch low and high beam/i)
  })

  test('returns a not-found page for unknown routes', async ({ page }) => {
    await page.goto('/unknown-route')
    await expect(page).toHaveURL(/\/unknown-route$/)
    await expect(page.getByRole('heading', { name: 'Page not found' })).toBeVisible()
  })
})

test('keeps a deep element ID readable in a narrow project tree', async ({ page }) => {
  await page.addInitScript(() => localStorage.setItem('taramisu.workspace.sidebarWidth', '200'))
  await page.goto('/projects/headlamp/threat-scenarios/ts-01')
  const tree = page.getByRole('navigation', { name: 'Project elements' })
  const link = tree.getByRole('link', { name: /^TS-1 Spoofed headlamp command on the CAN bus\s*, Threat scenario$/ })
  const code = link.getByText('TS-1', { exact: true })
  await expect(code).toBeInViewport({ ratio: 1 })
  const name = link.getByText('Spoofed headlamp command on the CAN bus', { exact: true })
  expect(await name.evaluate((text) => {
    const viewport = text.parentElement!
    return viewport.clientWidth > 0 && viewport.scrollWidth > viewport.clientWidth
  })).toBe(true)
})
