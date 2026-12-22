import type { Page } from '@playwright/test'
import { expect, test } from './fixtures.js'

const threat = '/projects/headlamp/threat-scenarios/ts-01'
const notes = (page: Page) => page.getByLabel('Technical notes')
const question = (page: Page) => page.getByRole('alertdialog', { name: 'Save your changes?' })
const choose = (page: Page, name: string) => question(page).getByRole('button', { name, exact: true }).click()

/** Opens the threat scenario from its Relations tab, so Back has a page to return to, and edits it. */
async function edit(page: Page) {
  await page.goto(`${threat}/relations`)
  await page.getByRole('link', { name: 'Definition', exact: true }).click()
  await notes(page).fill('Needs access to the CAN bus')
}

async function expectStay(page: Page) {
  await expect(question(page).getByRole('button', { name: 'Cancel' })).toBeFocused()
  await choose(page, 'Cancel')
  await expect(question(page)).toBeHidden()
  await expect(page).toHaveURL(new RegExp(`${threat}$`))
  await expect(notes(page)).toHaveValue('Needs access to the CAN bus')
  await expect(notes(page)).toBeFocused()
}

test('keeps an unsaved draft on browser Back until the user decides', async ({ page }) => {
  await edit(page)
  await page.evaluate(() => history.back())
  await expectStay(page)

  // Staying keeps the history: Back still leads to the same page, also when it is pressed twice.
  await page.evaluate(() => history.back())
  await expect(question(page)).toBeVisible()
  await page.evaluate(() => history.back())
  await expect(question(page)).toBeVisible()
  await expect(page).toHaveURL(new RegExp(`${threat}$`))
  await choose(page, 'Save')
  await expect(page).toHaveURL(/ts-01\/relations$/)

  await page.evaluate(() => history.forward())
  await expect(notes(page)).toHaveValue('Needs access to the CAN bus')
  await expect(page.getByRole('button', { name: 'Saved', exact: true })).toBeDisabled()
})

test('asks after the search and the create dialog, and returns the focus to the form', async ({ page }) => {
  await page.route('**/api/v1/search?*', (route) => route.fulfill({ json: {
    results: [{ id: 'a-01', type: 'assets', display_id: 'AS-1', name: 'Headlamp on/off command', project: { id: 'headlamp', name: 'Headlamp' } }],
    total: 1,
    next_offset: null,
  } }))
  await edit(page)
  await page.keyboard.press('ControlOrMeta+k')
  const search = page.getByRole('dialog')
  await search.getByRole('combobox').fill('AS-1')
  await expect(search.getByRole('option').first()).toContainText('AS-1')
  await page.keyboard.press('Enter')
  await expect(search).toBeHidden()
  await expectStay(page)

  await page.getByRole('button', { name: 'New', exact: true }).click()
  await page.getByRole('menuitem', { name: 'Asset', exact: true }).click()
  await page.getByRole('dialog').getByLabel(/^Name/).fill('Light sensor')
  await page.getByRole('dialog').getByRole('button', { name: 'Create & open' }).click()
  await expectStay(page)

  await page.getByRole('button', { name: 'Graph', exact: true }).click()
  await choose(page, 'Discard')
  await expect(page.getByRole('region', { name: 'Relation graph' })).toBeVisible()
  await page.getByRole('button', { name: 'Details', exact: true }).click()
  await expect(notes(page)).not.toHaveValue('Needs access to the CAN bus')
})

test('lets the browser ask before a reload, only while there are unsaved edits', async ({ page }) => {
  const asked: string[] = []
  page.on('dialog', async (dialog) => {
    asked.push(dialog.type())
    await dialog.dismiss()
  })
  await edit(page)
  await page.evaluate(() => location.reload())
  await expect.poll(() => asked).toEqual(['beforeunload'])
  await expect(notes(page)).toHaveValue('Needs access to the CAN bus')

  await page.getByRole('button', { name: 'Save', exact: true }).click()
  await expect(page.getByRole('button', { name: 'Saved', exact: true })).toBeVisible()
  await page.reload()
  await expect(notes(page)).toBeVisible()
  expect(asked).toHaveLength(1)
})

for (const width of [360, 700, 1280]) {
  test(`keeps the German choices inside the question at ${width} px`, async ({ page }) => {
    await page.setViewportSize({ width, height: 800 })
    await page.addInitScript(() => localStorage.setItem('taramisu.language', 'de'))
    await page.goto(threat)
    await page.locator('form textarea').first().fill('Zugriff auf den CAN-Bus')
    await page.getByRole('button', { name: 'Graph', exact: true }).click()

    const dialog = page.getByRole('alertdialog', { name: 'Änderungen speichern?' })
    await expect(dialog.getByRole('button')).toHaveCount(3)
    expect(await dialog.evaluate((element) => element.scrollWidth - element.clientWidth)).toBe(0)
    await expect(dialog.getByRole('button', { name: 'Speichern' })).toBeInViewport({ ratio: 1 })
  })
}

test.describe('on a narrow touch screen', () => {
  test.use({ hasTouch: true, viewport: { width: 360, height: 640 } })

  test('shows all choices', async ({ page }) => {
    await edit(page)
    await page.getByRole('link', { name: 'Risks', exact: true }).tap()
    await expect(question(page)).toBeInViewport({ ratio: 1 })
    for (const name of ['Cancel', 'Discard', 'Save']) {
      await expect(question(page).getByRole('button', { name, exact: true })).toBeInViewport({ ratio: 1 })
    }
    await question(page).getByRole('button', { name: 'Save' }).tap()
    await expect(page).toHaveURL(/ts-01\/risks$/)
  })
})
