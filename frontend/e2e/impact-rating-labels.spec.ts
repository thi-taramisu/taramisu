import type { Locator, Page } from '@playwright/test'
import { expect, test } from './fixtures.js'

/** Labels that wrap inside a word or run out of their segment. The levels are single words, so each needs exactly one line. */
function brokenLabels(rows: Locator) {
  return rows.locator('label').evaluateAll((labels) => labels.flatMap((label) => {
    const text = document.createRange()
    text.selectNodeContents(label.querySelector('span')!)
    const box = label.getBoundingClientRect()
    const lines = [...text.getClientRects()]
    const tops = new Set(lines.map(({ top }) => Math.round(top)))
    const outside = lines.some(({ left, right }) => left < box.left || right > box.right)
    return tops.size > 1 || outside ? [label.textContent] : []
  }))
}

/** Ratings and clear buttons that end outside the form, which cuts them off. */
const cutOff = (page: Page) => page.locator('form').evaluate((form) => {
  const { right } = form.getBoundingClientRect()
  return [...form.querySelectorAll('[role=radiogroup] label, [role=radiogroup] + button')]
    .filter((element) => element.getBoundingClientRect().right > right)
    .map((element) => element.textContent || element.getAttribute('aria-label'))
})

const boxes = (row: Locator) => row.locator('label').evaluateAll((labels) => labels.map((label) => {
  const { x, y, width, height } = label.getBoundingClientRect()
  return [x, y, width, height].map(Math.round)
}))

async function openImpact(page: Page, language: 'de' | 'en', width: number) {
  await page.addInitScript((value) => localStorage.setItem('taramisu.language', value), language)
  await page.setViewportSize({ width, height: 900 })
  await page.goto('/projects/headlamp/damage-scenarios/ds-01/impact')
  await expect(page.getByRole('radiogroup')).toHaveCount(4)
  // The widths depend on the font, which replaces the fallback once it is loaded.
  await page.evaluate(() => document.fonts.ready.then(() => undefined))
}

for (const language of ['de', 'en'] as const) {
  // 336px is the narrowest window with the levels two by two, 320px has them one below the other.
  for (const width of [1440, 1280, 1100, 768, 390, 336, 320, 305]) {
    test(`shows every impact level as a whole word at ${width}px (${language})`, async ({ page }, testInfo) => {
      await openImpact(page, language, width)
      const rows = page.getByRole('radiogroup')
      await page.screenshot({ path: testInfo.outputPath('impact.png'), animations: 'disabled' })
      expect(await brokenLabels(rows)).toEqual([])
      expect(await cutOff(page)).toEqual([])
    })
  }
}

for (const size of [125, 150, 200]) {
  test(`shows whole words with text enlarged to ${size}%`, async ({ page }, testInfo) => {
    await openImpact(page, 'de', 1440)
    await page.addStyleTag({ content: `html { font-size: ${size}% }` })
    await page.screenshot({ path: testInfo.outputPath('impact.png'), animations: 'disabled' })
    expect(await brokenLabels(page.getByRole('radiogroup'))).toEqual([])
    expect(await cutOff(page)).toEqual([])
  })
}

for (const width of [1440, 390]) {
  test(`keeps the layout and the arrow keys while rating at ${width}px`, async ({ page }) => {
    await openImpact(page, 'de', width)
    const row = page.getByRole('radiogroup', { name: 'Finanzen', exact: true })
    const before = await boxes(row)
    await row.getByText('Schwerwiegend', { exact: true }).click()
    for (const level of ['Erheblich', 'Mäßig', 'Vernachlässigbar', 'Ausgelassen']) {
      await page.keyboard.press('ArrowRight')
      await expect(row.getByRole('radio', { name: level, exact: true })).toBeChecked()
      expect(await boxes(row)).toEqual(before)
    }
  })
}
