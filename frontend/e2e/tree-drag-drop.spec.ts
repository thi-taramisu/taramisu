import { expect, test } from './fixtures.js'

// Native HTML drag and drop in the sidebar tree (#349); the unit tests can only simulate its events in jsdom.
test.describe('Drag and drop in the project tree', () => {
  test('links an unassigned element by dropping it on a parent and undoes it from the toast', async ({ page }) => {
    await page.goto('/projects/headlamp')
    const tree = page.getByRole('navigation', { name: 'Project elements' })
    const threat = 'TS-3 Denial of service on the body control ECU'
    const below = (link: string) => tree.getByRole('link', { name: link }).locator('xpath=ancestor::li[1]')
    const unassignedSection = tree.getByRole('button', { name: /^Unassigned in IT-1 Headlamp system/ }).locator('xpath=ancestor::li[1]')
    // Branches start collapsed.
    await tree.getByRole('button', { name: 'Expand IT-1 Headlamp system' }).click()
    await tree.getByRole('button', { name: 'Expand AS-1 Headlamp on/off command' }).click()
    await tree.getByRole('button', { name: 'Expand DS-1 Headlamp turns off while driving at night' }).click()
    await tree.getByRole('button', { name: /^Unassigned in IT-1 Headlamp system/ }).click()
    await expect(unassignedSection.getByRole('link', { name: threat })).toBeVisible()

    await tree.getByRole('link', { name: threat }).dragTo(tree.getByRole('link', { name: 'DS-1 Headlamp turns off while driving at night' }))

    await expect(page.getByText('Threat scenario TS-3 linked to Damage scenario DS-1', { exact: true })).toBeVisible()
    await expect(below('DS-1 Headlamp turns off while driving at night').getByRole('link', { name: threat })).toBeVisible()
    await expect(unassignedSection.getByRole('link', { name: threat })).toHaveCount(0)

    await page.getByRole('button', { name: 'Undo' }).click()

    await expect(page.getByText('Undone, the links are as before.')).toBeVisible()
    await expect(unassignedSection.getByRole('link', { name: threat })).toBeVisible()
    await expect(below('DS-1 Headlamp turns off while driving at night').getByRole('link', { name: threat })).toHaveCount(0)
  })

  test('deletes an element by dropping it on the delete zone', async ({ page }) => {
    await page.goto('/projects/headlamp/attack-paths/ap-01')
    const path = page.getByRole('navigation', { name: 'Project elements' }).getByRole('link', { name: 'AP-1 Compromised navigation ECU via cellular' })
    await path.hover()
    await page.mouse.down()
    // The zone only exists during the drag, so `dragTo` cannot be used.
    await page.mouse.move(600, 400, { steps: 5 })
    await page.locator('[data-delete-zone]').hover()
    await page.mouse.up()

    await page.getByRole('alertdialog').getByRole('button', { name: 'Delete attack path' }).click()

    await expect(page).toHaveURL(/\/projects\/headlamp\/items\/i-01$/)
    await expect(path).toHaveCount(0)
  })
})
