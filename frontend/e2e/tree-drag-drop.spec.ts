import { expect, test } from '@playwright/test'

// Native HTML drag and drop in the sidebar tree (#349); the unit tests can only simulate its events in jsdom.
test.describe('Drag and drop in the project tree', () => {
  test('links an unassigned element by dropping it on a parent and undoes it from the toast', async ({ page }) => {
    await page.goto('/projects/headlamp')
    const tree = page.getByRole('navigation', { name: 'Project elements' })
    const threat = 'TS-3 Denial of service on the body control ECU'
    const below = (link: string) => tree.getByRole('link', { name: link }).locator('xpath=ancestor::li[1]')
    const unassignedSection = tree.getByRole('button', { name: /^Unassigned in Headlamp system/ }).locator('xpath=ancestor::li[1]')
    await expect(unassignedSection.getByRole('link', { name: threat })).toBeVisible()

    await tree.getByRole('link', { name: threat }).dragTo(tree.getByRole('link', { name: 'DS-1 Headlamp turns off while driving at night' }))

    await expect(page.getByText('Threat Scenario TS-3 linked to Damage Scenario DS-1', { exact: true })).toBeVisible()
    await expect(below('DS-1 Headlamp turns off while driving at night').getByRole('link', { name: threat })).toBeVisible()
    await expect(unassignedSection.getByRole('link', { name: threat })).toHaveCount(0)

    await page.getByRole('button', { name: 'Undo' }).click()

    await expect(page.getByText('Undone, the links are as before.')).toBeVisible()
    await expect(unassignedSection.getByRole('link', { name: threat })).toBeVisible()
    await expect(below('DS-1 Headlamp turns off while driving at night').getByRole('link', { name: threat })).toHaveCount(0)
  })
})
