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
  await page.getByRole('link', { name: 'Headlamp System (example)' }).click()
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
  await expect(page.locator('html')).toHaveAttribute('data-color-scheme', 'ocean')
  await expect(page.locator('#root')).toBeEmpty()
})

test('invalid saved values fall back to light without consulting the OS preference', async ({ page }) => {
  await page.emulateMedia({ colorScheme: 'dark' })
  await page.addInitScript("localStorage.setItem('taramisu.theme', 'invalid'); localStorage.setItem('taramisu.colorScheme', 'invalid')")
  await page.goto('/projects')
  await openAppearance(page)
  await expect(page.getByRole('button', { name: 'Dark', exact: true })).toHaveAttribute('aria-pressed', 'false')
  await expect(page.locator('html')).not.toHaveClass(/dark/)
  await page.goto('/design-system/colors')
  await expect(page.getByRole('combobox', { name: 'Colour scheme' })).toHaveValue('neutral')
})

test('diagrams stay light in light mode even with a dark system preference', async ({ page }) => {
  await page.emulateMedia({ colorScheme: 'dark' })
  for (const path of ['/projects/headlamp/items/i-01', '/projects/headlamp/threat-scenarios/ts-01?view=graph']) {
    await page.goto(path)
    const canvas = page.locator('.react-flow')
    await expect(canvas).toBeVisible()
    await expect(canvas).toHaveCSS('color-scheme', 'light')
    await expect(canvas).toHaveCSS('background-color', 'rgba(0, 0, 0, 0)')
  }
})

test('item diagram, settings and risk views remain usable in dark mode', async ({ page }) => {
  await page.addInitScript("localStorage.setItem('taramisu.theme', 'dark')")
  await page.goto('/projects/headlamp/items/i-01')
  await expect(page.locator('.react-flow.dark')).toBeVisible()
  await expect(page.getByText('Body control ECU', { exact: true })).toBeVisible()
  await page.getByRole('link', { name: 'Assets (4)', exact: true }).click()
  await expect(page.getByRole('table')).toBeVisible()
  await page.getByRole('button', { name: 'Add Asset', exact: true }).click()
  await expect(page.getByRole('dialog')).toBeVisible()
  await page.keyboard.press('Escape')
  await page.getByRole('link', { name: 'Risks', exact: true }).click()
  await expect(page.getByRole('table')).toBeVisible()
  await page.keyboard.press('Escape')
  await page.getByRole('link', { name: 'Settings', exact: true }).click()
  await expect(page.getByRole('textbox', { name: /Name/ })).toBeVisible()
  await openAppearance(page)
  await expect(page.getByRole('button', { name: 'Dark', exact: true })).toHaveAttribute('aria-pressed', 'true')
})

test('selects all palettes globally, independently of dark mode, and restores the selection', async ({ page }) => {
  await page.goto('/projects')
  const select = page.getByRole('combobox', { name: 'Colour scheme' })
  const toggle = page.getByRole('button', { name: 'Dark', exact: true })
  await openAppearance(page)
  const logo = page.locator('main img').first()
  const coverage = page.getByRole('button', { name: 'TARA coverage', exact: true })
  const palettes = new Set<string>()
  await expect(coverage).toBeVisible()
  const stageColors = () => coverage.locator(':scope > span').evaluateAll(stages =>
    stages.map(stage => getComputedStyle(stage).color),
  )
  const projectIcon = await logo.screenshot()
  const backgrounds: string[] = []
  for (const scheme of ['neutral', 'ocean', 'iris']) {
    await select.selectOption(scheme)
    await expect(page.locator('html')).toHaveAttribute('data-color-scheme', scheme)
    await expect(page.locator('html')).not.toHaveClass(/dark/)
    backgrounds.push(await page.evaluate('getComputedStyle(document.body).backgroundColor'))
    expect(await logo.screenshot()).toEqual(projectIcon)
    const colors = await stageColors()
    expect(new Set(colors).size).toBe(5)
    palettes.add(colors.join('|'))
  }
  expect(new Set(backgrounds).size).toBe(3)
  expect(palettes.size).toBe(3)
  const lightColors = await stageColors()
  await toggle.click()
  const darkColors = await stageColors()
  expect(new Set(darkColors).size).toBe(5)
  expect(darkColors).not.toEqual(lightColors)
  await page.keyboard.press('Escape')
  await page.getByRole('link', { name: 'Headlamp System (example)' }).click()
  await openAppearance(page)
  await expect(toggle).toHaveAttribute('aria-pressed', 'true')
  await expect(page.locator('html')).toHaveAttribute('data-color-scheme', 'iris')
  await expect(select).toHaveValue('iris')
  await page.keyboard.press('Escape')
  await page.goto('/design-system/colors')
  await page.reload()
  await expect(select).toHaveValue('iris')
  await expect(page.locator('html')).toHaveClass(/dark/)
})
