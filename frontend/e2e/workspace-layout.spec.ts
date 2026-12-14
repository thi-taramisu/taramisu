import { expect, test } from '@playwright/test'

test.describe('Workspace layout', () => {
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
