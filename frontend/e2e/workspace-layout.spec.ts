import { expect, test } from './fixtures.js'
import { stubProjectsApi } from './support/projectsApi.ts'

test.describe('Workspace layout', () => {
  test('keeps field guidance when opening the sidebar on mobile', async ({ page }) => {
    await page.setViewportSize({ width: 390, height: 844 })
    await page.goto('/projects/headlamp/damage-scenarios/ds-01')
    await page.getByLabel('Harm to road user').focus()
    await page.getByRole('button', { name: 'Element details' }).click()
    const dialog = page.getByRole('dialog', { name: 'Element details' })
    await dialog.getByRole('tab', { name: 'Guidance' }).click()
    await expect(dialog.getByRole('heading', { name: 'Harm to road user' })).toBeVisible()
    await expect(dialog.getByRole('link', { name: 'rate' })).toHaveAttribute('href', '/docs/reference/impact-rating/')
  })

  test('contains keyboard focus in the mobile sidebar and restores it on Escape', async ({ page }) => {
    await page.setViewportSize({ width: 390, height: 844 })
    await page.goto('/projects/headlamp')
    const dialog = page.getByRole('dialog', { name: 'Element details' })
    const close = dialog.getByRole('button', { name: 'Close sidebar' })
    const toggle = page.getByRole('button', { name: 'Element details' })
    await expect(dialog).toHaveCount(0)
    await toggle.click()
    await expect(close).toBeFocused()
    await page.keyboard.press('Tab')
    await expect(dialog.getByRole('tab', { name: 'Attachments' })).toBeFocused()
    await page.keyboard.press('Escape')
    await expect(dialog).toHaveCount(0)
    await expect(toggle).toBeFocused()
    await page.keyboard.press('Enter')
    await expect(close).toBeFocused()
    for (const shortcut of ['Control+k', 'Meta+k']) {
      await page.keyboard.press(shortcut)
      await expect(page.locator('[role="dialog"]')).toHaveCount(0)
      await expect(close).toBeFocused()
    }
    await close.click()
    await expect(dialog).toHaveCount(0)
  })

  test('keeps Ask and element details accessible across header sizes', async ({ page }) => {
    await page.route('**/api/v1/assistant', route => route.fulfill({ json: { enabled: true } }))
    await page.goto('/projects/headlamp')
    const header = page.getByRole('banner')
    const ask = header.getByRole('button', { name: 'Ask the assistant' })
    const details = header.getByRole('button', { name: 'Element details' })
    for (const width of [1440, 1280, 768, 640, 360]) {
      await page.setViewportSize({ width, height: 800 })
      await expect(ask).toBeInViewport({ ratio: 1 })
      await expect(details).toBeInViewport({ ratio: 1 })
      await expect(header.getByRole('button', { name: 'Search projects and elements' })).toBeInViewport({ ratio: 1 })
    }
    await ask.click()
    await expect(page.getByRole('tab', { name: 'AI' })).toHaveAttribute('aria-selected', 'true')
    await page.keyboard.press('Escape')
    await expect(ask).toBeFocused()
  })

  test('keeps the docked preference separate from the temporary overlay', async ({ page }) => {
    await page.setViewportSize({ width: 1400, height: 900 })
    await page.goto('/projects/headlamp')
    const toggle = page.getByRole('button', { name: 'Element details' })
    await expect(toggle).toHaveAttribute('aria-expanded', 'true')
    await toggle.focus()
    await page.setViewportSize({ width: 1200, height: 900 })
    await expect(toggle).toHaveAttribute('aria-expanded', 'false')
    await expect(toggle).toBeFocused()
    await toggle.click()
    await expect(page.getByRole('dialog', { name: 'Element details' })).toBeVisible()
    await page.reload()
    await expect(toggle).toHaveAttribute('aria-expanded', 'false')
    await page.setViewportSize({ width: 1400, height: 900 })
    await expect(toggle).toHaveAttribute('aria-expanded', 'true')
    await toggle.click()
    await page.setViewportSize({ width: 1200, height: 900 })
    await toggle.click()
    await expect(page.getByRole('dialog', { name: 'Element details' })).toBeVisible()
    await page.setViewportSize({ width: 1400, height: 900 })
    await expect(toggle).toHaveAttribute('aria-expanded', 'false')
    await page.setViewportSize({ width: 1200, height: 900 })
    await expect(toggle).toHaveAttribute('aria-expanded', 'false')
  })

  test('scrolls long pages inside the content area and not the whole window', async ({ page }) => {
    await page.setViewportSize({ width: 1300, height: 600 })
    await page.goto('/projects/headlamp/threat-scenarios/ts-01')
    await expect(page.getByRole('group', { name: 'Targeted assets and compromised properties' })).toBeAttached()

    const { documentHeight, windowHeight, contentScrolls } = await page.locator('main').evaluate((main) => ({
      documentHeight: main.ownerDocument.documentElement.scrollHeight,
      windowHeight: main.ownerDocument.documentElement.clientHeight,
      contentScrolls: main.scrollHeight > main.clientHeight,
    }))

    expect(documentHeight).toBe(windowHeight)
    expect(contentScrolls).toBe(true)
  })

  test('scrolls the sidebar content above its footer and not behind it', async ({ page }) => {
    await page.setViewportSize({ width: 1300, height: 500 })
    // Branches start collapsed; the path to an attack path makes the tree long enough to scroll.
    await page.goto('/projects/headlamp/attack-paths/ap-01')
    await expect(page.locator('#main-sidebar').getByRole('link', { name: /^AP-1 / })).toBeVisible()
    const settings = page.locator('#main-sidebar').getByRole('link', { name: 'Settings' })
    await expect(settings).toBeInViewport({ ratio: 1 })

    const { scrollers, containsFooter, scrollerBottom, footerTop } = await settings.evaluate((link) => {
      const nav = link.closest('nav')!
      const view = link.ownerDocument.defaultView!
      const scrolling = [nav, ...nav.querySelectorAll('*')].filter((element) =>
        ['auto', 'scroll'].includes(view.getComputedStyle(element).overflowY) && element.scrollHeight > element.clientHeight)
      return {
        scrollers: scrolling.length,
        containsFooter: scrolling.some((element) => element.contains(link)),
        scrollerBottom: scrolling[0]?.getBoundingClientRect().bottom ?? 0,
        footerTop: link.getBoundingClientRect().top,
      }
    })

    // One scroll area for the long tree, which ends where the footer starts.
    expect(scrollers).toBe(1)
    expect(containsFooter).toBe(false)
    expect(scrollerBottom).toBeLessThanOrEqual(footerTop)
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
    await expect(dialog.getByText('All accessible projects', { exact: true })).toBeVisible()
    await page.keyboard.press('Escape')
    await expect(header.getByRole('button', { name: 'Authenticated User' })).toBeVisible()
  }
})

test('keeps search and the assistant independently accessible in the narrow header', async ({ page }) => {
  await stubProjectsApi(page)
  await page.route('**/api/v1/assistant', route => route.fulfill({ json: { enabled: true } }))
  await page.setViewportSize({ width: 360, height: 800 })
  await page.goto('/projects')
  const header = page.getByRole('banner')
  const assistant = header.getByRole('button', { name: 'Ask the assistant' })
  const search = header.getByRole('button', { name: 'Search projects and elements' })
  const dialog = page.getByRole('dialog', { name: 'Search projects and elements' })

  await expect(assistant).toBeInViewport()
  await search.click()
  await expect(dialog).toBeVisible()
  await page.keyboard.press('Escape')
  await expect(assistant).toHaveAttribute('aria-pressed', 'false')
  await assistant.click()
  await expect(page.getByRole('complementary', { name: 'Assistant' })).toBeInViewport({ ratio: 1 })
  await expect(header.getByRole('button', { name: 'Expand sidebar' })).toBeInViewport({ ratio: 1 })
  await expect(dialog).toBeHidden()
  await assistant.click()
  await expect(assistant).toHaveAttribute('aria-pressed', 'false')
})

test('opens the project tree on a phone and returns the full width to the editor', async ({ page }) => {
  await page.setViewportSize({ width: 360, height: 800 })
  await page.goto('/projects/headlamp')
  await page.getByRole('button', { name: 'Expand sidebar' }).click()
  const tree = page.getByRole('navigation', { name: 'Project elements' })
  await tree.getByRole('link', { name: 'IT-1 Headlamp system', exact: true }).click()
  await expect(page.getByRole('button', { name: 'Expand sidebar' })).toHaveAttribute('aria-expanded', 'false')
  await expect(tree).toBeHidden()
  expect((await page.getByRole('main').boundingBox())?.width).toBe(360)
})

test('keeps the project path usable with the sidebar closed in settings', async ({ page }) => {
  await stubProjectsApi(page)
  await page.setViewportSize({ width: 1024, height: 800 })
  await page.goto('/projects/headlamp/settings/members')
  const header = page.getByRole('banner')
  const path = header.getByRole('navigation', { name: 'Projects' })
  const project = path.getByRole('link', { name: 'Headlamp System' })
  await expect(project).toBeVisible()
  await header.getByRole('button', { name: 'Collapse sidebar' }).click()
  await expect(page.getByRole('navigation', { name: 'Settings' })).toBeHidden()

  await project.click()
  await expect(page).toHaveURL(/\/projects\/headlamp$/)
  await expect(path.locator('[aria-current=true]')).toHaveText('Headlamp System')
  await expect(page.getByRole('button', { name: 'Expand sidebar' })).toBeVisible()
  await path.getByRole('link', { name: 'Projects' }).click()
  await expect(page).toHaveURL(/\/projects$/)
  await page.getByRole('button', { name: 'Expand sidebar' }).click()
  await expect(page.getByRole('navigation', { name: 'Main navigation' })).toBeVisible()
})
