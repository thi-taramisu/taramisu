import { expect, test } from './fixtures.js'

const threat = '/projects/headlamp/threat-scenarios/ts-01'

test('renames an element from its heading with the keyboard', async ({ page }) => {
  await page.goto(`${threat}/risks`)
  const name = page.getByRole('textbox', { name: /^Name/ })
  await page.getByRole('link', { name: 'Rename' }).focus()
  await page.keyboard.press('Enter')
  await expect(name).toBeFocused()
  await page.keyboard.type('Forged headlamp command')
  await page.keyboard.press('Enter')
  await expect(page.getByRole('heading', { level: 1 })).toHaveText(/^Forged headlamp command/)

  // The request to rename is used up, so returning to the page does not move the focus.
  await page.goBack()
  await expect(page).toHaveURL(/ts-01\/risks$/)
  await page.goForward()
  await expect(name).toHaveValue('Forged headlamp command')
  await expect(name).not.toBeFocused()
  await page.reload()
  await expect(name).toBeVisible()
  await expect(name).not.toBeFocused()
})

test('keeps the rename link next to the last word of a wrapped name', async ({ page }) => {
  await page.goto(threat)
  await expect(page.getByRole('link', { name: 'Rename' })).toBeVisible()
  for (let width = 320; width <= 480; width += 10) {
    await page.setViewportSize({ width, height: 800 })
    const distance = await page.getByRole('heading', { level: 1 }).evaluate((heading) => {
      const text = document.createRange()
      text.selectNodeContents(heading.firstChild!)
      const lastLine = [...text.getClientRects()].at(-1)!
      const link = heading.nextElementSibling!.getBoundingClientRect()
      return { x: link.left - lastLine.right, y: Math.abs(link.top + link.bottom - lastLine.top - lastLine.bottom) / 2 }
    })
    expect(distance.x, `${width} px`).toBeGreaterThanOrEqual(0)
    expect(distance.x, `${width} px`).toBeLessThan(10)
    expect(distance.y, `${width} px`).toBeLessThan(5)
  }
})

test('keeps a name of one long word and its rename link inside the page', async ({ page }) => {
  const word = 'Fahrzeugkommunikationsschnittstelle'
  await page.goto(threat)
  await page.getByRole('textbox', { name: /^Name/ }).fill(word)
  await page.keyboard.press('Enter')
  const heading = page.getByRole('heading', { level: 1 })
  await expect(heading).toHaveText(new RegExp(`^${word}`))
  for (let width = 320; width <= 1440; width += 20) {
    await page.setViewportSize({ width, height: 800 })
    const outside = await heading.evaluate((element) => {
      const column = element.parentElement!.getBoundingClientRect()
      const text = document.createRange()
      text.selectNodeContents(element.firstChild!)
      return [...text.getClientRects(), element.nextElementSibling!.getBoundingClientRect()]
        .filter(({ left, right }) => left < column.left || right > column.right + 1).length
    })
    expect(outside, `${width} px`).toBe(0)
  }
})
