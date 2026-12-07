import { expect, test } from './fixtures.js'
import { stubProjectsApi } from './support/projectsApi.ts'

test.describe('Workspace layout', () => {
  test('scrolls long pages inside the content area and not the whole window', async ({ page }) => {
    await page.setViewportSize({ width: 1300, height: 600 })
    await page.goto('/projects/headlamp/threat-scenarios/ts-01')
    await expect(page.getByRole('group', { name: 'Targeted Assets and Compromised Properties' })).toBeAttached()

    const { documentHeight, windowHeight, contentScrolls } = await page.locator('main').evaluate((main) => ({
      documentHeight: main.ownerDocument.documentElement.scrollHeight,
      windowHeight: main.ownerDocument.documentElement.clientHeight,
      contentScrolls: main.scrollHeight > main.clientHeight,
    }))

    expect(documentHeight).toBe(windowHeight)
    expect(contentScrolls).toBe(true)
  })
})

test('keeps global search and account actions accessible across project routes on a narrow screen', async ({ page }) => {
  await stubProjectsApi(page)
  await page.setViewportSize({ width: 360, height: 800 })
  const header = page.getByRole('banner')
  const search = page.getByRole('button', { name: 'Search projects and elements' })
  for (const route of ['/projects', '/projects/headlamp', '/projects/headlamp/settings/members']) {
    await page.goto(route)
    await expect(search).toHaveCount(1)
    await expect(header.getByRole('button', { name: 'Search projects and elements' })).toBeInViewport()
    await search.click()
    const dialog = page.getByRole('dialog', { name: 'Search projects and elements' })
    await expect(dialog).toBeVisible()
    if (route !== '/projects') await expect(dialog.getByRole('button', { name: 'Remove Headlamp System filter' })).toBeVisible()
    await page.keyboard.press('Escape')
    const account = header.getByRole('button', { name: 'Authenticated User' })
    await expect(account).toBeInViewport()
    await account.click()
    await expect(page.getByRole('button', { name: 'Sign out' })).toBeVisible()
    await page.keyboard.press('Escape')
    await expect(account).toBeFocused()
  }
})
