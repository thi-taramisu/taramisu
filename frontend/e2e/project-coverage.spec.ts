import { expect, test } from '@playwright/test'

test.describe('Coverage of the project page', () => {
  test('returns to the selected step when going back from an element', async ({ page }) => {
    await page.goto('/projects/headlamp')
    await page.getByRole('button', { name: /^Feasibility: / }).click()
    await page.getByRole('region', { name: 'Attack paths without a rating' }).getByRole('link', { name: /^AP-12 / }).click()
    await expect(page).toHaveURL(/\/attack-paths\/ap-12\/rating$/)

    await page.goBack()
    await expect(page.getByRole('region', { name: 'Attack paths without a rating' })).toBeVisible()
  })
})
