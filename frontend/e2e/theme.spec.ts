import { expect, test } from './fixtures.js'
import type { Page } from '@playwright/test'
import { stubProjectsApi } from './support/projectsApi.ts'

async function openAppearance(page: Page) {
  await page.getByRole('banner').getByRole('button', { name: 'Authenticated User' }).click()
}

// `vite preview` runs without the backend; the example project is listed once the project list loads.
test.beforeEach(async ({ page }) => {
  await stubProjectsApi(page)
})

test('defaults to light even with a dark system preference; persists across pages and reloads', async ({ page }) => {
  await page.emulateMedia({ colorScheme: 'dark' })
  await page.goto('/projects')
  const toggle = page.getByRole('button', { name: 'Dark', exact: true })
  await openAppearance(page)
  await expect(toggle).toHaveAttribute('aria-pressed', 'false')
  await expect(page.locator('html')).not.toHaveClass(/dark/)
  await toggle.click()
  await expect(page.locator('html')).toHaveClass(/dark/)
  expect(await page.evaluate("localStorage.getItem('taramisu.theme')")).toBe('dark')
  await page.reload()
  await openAppearance(page)
  await expect(toggle).toHaveAttribute('aria-pressed', 'true')
  await page.keyboard.press('Escape')
  await page.getByRole('main').getByRole('link', { name: 'Headlamp System' }).click()
  await openAppearance(page)
  await expect(toggle).toHaveAttribute('aria-pressed', 'true')
  await page.keyboard.press('Escape')
  await page.getByRole('link', { name: 'Settings', exact: true }).click()
  await openAppearance(page)
  await expect(toggle).toHaveAttribute('aria-pressed', 'true')
  await page.getByRole('button', { name: 'Light', exact: true }).click()
  await expect(page.locator('html')).not.toHaveClass(/dark/)
  await page.reload()
  await openAppearance(page)
  await expect(toggle).toHaveAttribute('aria-pressed', 'false')
})

test('applies the saved mode before the React application can execute', async ({ page }) => {
  await page.addInitScript("localStorage.setItem('taramisu.theme', 'dark'); localStorage.setItem('taramisu.colorScheme', 'ocean')")
  // With the application bundles blocked, only the early theme bootstrap can apply the preference.
  await page.route('**/assets/*.js', (route) => route.abort())
  await page.goto('/projects')
  await expect(page.locator('html')).toHaveClass(/dark/)
  expect(await page.locator('html').evaluate((element) => element.getAttribute('style'))).toContain('color-scheme: dark')
  await expect(page.locator('html')).not.toHaveAttribute('data-color-scheme')
  await expect(page.locator('#root')).toBeEmpty()
})

test('invalid saved values fall back to light without consulting the OS preference', async ({ page }) => {
  await page.emulateMedia({ colorScheme: 'dark' })
  await page.addInitScript("localStorage.setItem('taramisu.theme', 'invalid'); localStorage.setItem('taramisu.colorScheme', 'invalid')")
  await page.goto('/projects')
  await openAppearance(page)
  await expect(page.getByRole('button', { name: 'Dark', exact: true })).toHaveAttribute('aria-pressed', 'false')
  await expect(page.locator('html')).not.toHaveClass(/dark/)
  await expect(page.getByRole('combobox', { name: 'Colour scheme' })).toHaveCount(0)
})

test('diagrams stay light in light mode even with a dark system preference', async ({ page }) => {
  await page.emulateMedia({ colorScheme: 'dark' })
  for (const path of ['/projects/headlamp/items/i-01?view=graph', '/projects/headlamp/threat-scenarios/ts-01?view=graph']) {
    await page.goto(path)
    const canvas = page.locator('.react-flow')
    await expect(canvas).toBeVisible()
    await expect(canvas).toHaveCSS('color-scheme', 'light')
    await expect(canvas).toHaveCSS('background-color', 'rgba(0, 0, 0, 0)')
  }
})

test('item graph, settings and risk views remain usable in dark mode', async ({ page }) => {
  await page.addInitScript("localStorage.setItem('taramisu.theme', 'dark')")
  await page.goto('/projects/headlamp/items/i-01?view=graph')
  await expect(page.locator('html')).toHaveClass(/dark/)
  await expect(page.getByRole('region', { name: 'Relation graph' })).toBeVisible()
  await page.goto('/projects/headlamp/items/i-01')
  await page.getByRole('link', { name: 'Assets 4', exact: true }).click()
  await expect(page.getByRole('region', { name: 'Assets', exact: true }).getByRole('list')).toBeVisible()
  await page.getByRole('button', { name: 'Add asset', exact: true }).click()
  await expect(page.getByRole('dialog')).toBeVisible()
  await page.keyboard.press('Escape')
  await page.getByRole('navigation', { name: 'Breadcrumbs' }).getByRole('link', { name: 'Headlamp System', exact: true }).click()
  await page.getByRole('link', { name: 'Risk Overview', exact: true }).click()
  await expect(page.getByRole('region', { name: 'Risk overview' })).toBeVisible()
  await page.keyboard.press('Escape')
  await page.getByRole('link', { name: 'Settings', exact: true }).click()
  await expect(page.getByRole('textbox', { name: /Name/ })).toBeVisible()
  await openAppearance(page)
  await expect(page.getByRole('button', { name: 'Dark', exact: true })).toHaveAttribute('aria-pressed', 'true')
})

test('keeps coverage stages distinct in both modes and preserves the project image', async ({ page }) => {
  await page.goto('/projects')
  const coverage = page.getByRole('button', { name: 'TARA coverage', exact: true })
  await expect(coverage).toBeVisible()
  const stageColors = () => coverage.locator(':scope > span').evaluateAll(stages =>
    stages.map(stage => getComputedStyle(stage).color),
  )
  const projectImage = page.locator('main img').first()
  const lightImage = await projectImage.getAttribute('src')
  const lightColors = await stageColors()
  expect(new Set(lightColors).size).toBe(5)

  await openAppearance(page)
  await page.getByRole('button', { name: 'Dark', exact: true }).click()
  await expect(page.locator('html')).toHaveClass(/dark/)
  const darkColors = await stageColors()
  expect(new Set(darkColors).size).toBe(5)
  expect(darkColors).not.toEqual(lightColors)
  await expect(projectImage).toHaveAttribute('src', lightImage!)
})
