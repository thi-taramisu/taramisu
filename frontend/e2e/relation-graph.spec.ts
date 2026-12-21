import { expect, test } from './fixtures.js'

test('explores risk-colored paths, switches display modes and jumps to related elements', async ({ page }) => {
  await page.goto('/projects/headlamp/threat-scenarios/ts-01?view=graph')
  const graph = page.getByRole('region', { name: 'Relation graph' })
  await expect(graph).toBeVisible()
  const rated = graph.getByRole('button', { name: /Attack path AP-2 Malicious.*Risk 4/ })
  const unrated = graph.getByRole('button', { name: /Attack path AP-1 Compromised.*Not rated/ })
  await expect(rated).toBeVisible()
  await expect(unrated).toBeVisible()
  await expect(graph.locator('.react-flow__edge')).toHaveCount(4)
  await page.getByRole('switch', { name: 'Minimal view' }).click()
  await expect(page).toHaveURL(/graphMode=minimal/)
  await expect(rated).not.toContainText('Malicious device')
  await rated.click({ position: { x: 20, y: 30 } })
  const details = page.getByRole('complementary', { name: 'Selected graph element' })
  await expect(details).toContainText('Malicious device on the OBD-II connector')
  await details.getByRole('link', { name: 'Jump to' }).click()
  await expect(page).toHaveURL(/attack-paths\/ap-02\?view=graph&graphMode=minimal/)
  const tree = page.getByRole('navigation', { name: 'Project elements' })
  await expect(tree.getByRole('link', { name: /AP-2 Malicious/ })).toHaveAttribute('aria-current', 'page')
  await expect(graph.locator('.react-flow__node')).toHaveCount(2)
  await graph.getByRole('button', { name: /Threat scenario TS-1 Spoofed/ }).click({ position: { x: 20, y: 30 } })
  await details.getByRole('link', { name: 'Jump to' }).click()
  await expect(graph.locator('.react-flow__node')).toHaveCount(5)
  await graph.getByRole('button', { name: /Damage scenario DS-1 Headlamp/ }).click({ position: { x: 20, y: 30 } })
  await details.getByRole('link', { name: 'Edit', exact: true }).click()
  await expect(page).toHaveURL(/damage-scenarios\/ds-01\?itemId=i-01$/)
  await expect(page.getByLabel('Harm to road user')).toBeVisible()
})

test('new mock damage scenarios appear in the graph after creation', async ({ page }) => {
  await page.goto('/projects/headlamp/assets/a-02')
  await page.getByRole('button', { name: 'New', exact: true }).click()
  await page.getByRole('menuitem', { name: 'Damage scenario', exact: true }).click()
  const dialog = page.getByRole('dialog')
  await dialog.getByLabel('Name', { exact: false }).fill('Firmware disables lighting')
  await dialog.getByRole('button', { name: 'Create & open' }).click()
  await page.getByRole('button', { name: 'Graph', exact: true }).click()
  const graph = page.getByRole('region', { name: 'Relation graph' })
  await expect(graph.getByRole('button', { name: /Damage scenario DS-2 Firmware disables lighting, Not rated/ })).toBeVisible()
  await expect(graph.getByRole('button', { name: /Asset AS-2 Body control ECU firmware, Not rated/ })).toBeVisible()
})

test('moves individual nodes, preserves positions across display modes and resets the layout', async ({ page }) => {
  await page.goto('/projects/headlamp/threat-scenarios/ts-01?view=graph')
  const graph = page.getByRole('region', { name: 'Relation graph' })
  const node = graph.locator('.react-flow__node[data-id="attack-paths:ap-02"]')
  const sibling = graph.locator('.react-flow__node[data-id="attack-paths:ap-01"]')
  const button = node.getByRole('button')
  await expect(button).toBeVisible()
  const original = await node.evaluate((element) => (element as unknown as { style: { transform: string } }).style.transform)
  const siblingOriginal = await sibling.evaluate((element) => (element as unknown as { style: { transform: string } }).style.transform)
  const edge = graph.locator('.react-flow__edge[data-id="attack-paths:ap-02->threat-scenarios:ts-01"] .react-flow__edge-path')
  const originalEdge = await edge.getAttribute('d')
  const box = (await button.boundingBox())!
  await page.mouse.move(box.x + 20, box.y + box.height / 2)
  await page.mouse.down()
  await page.mouse.move(box.x + 20 + 55, box.y + box.height / 2 - 30, { steps: 10 })
  await page.mouse.up()
  await expect.poll(() => node.evaluate((element) => (element as unknown as { style: { transform: string } }).style.transform)).not.toBe(original)
  const moved = await node.evaluate((element) => (element as unknown as { style: { transform: string } }).style.transform)
  expect(await sibling.evaluate((element) => (element as unknown as { style: { transform: string } }).style.transform)).toBe(siblingOriginal)
  await expect(edge).not.toHaveAttribute('d', originalEdge!)
  await expect(page.getByRole('complementary', { name: 'Selected graph element' })).toHaveCount(0)
  await page.getByRole('switch', { name: 'Minimal view' }).click()
  expect(await node.evaluate((element) => (element as unknown as { style: { transform: string } }).style.transform)).toBe(moved)
  await button.click({ position: { x: 20, y: 30 } })
  await expect(page.getByRole('complementary', { name: 'Selected graph element' })).toBeVisible()
  await page.getByRole('button', { name: 'Close element details' }).click()
  await page.getByRole('button', { name: 'Reset graph layout' }).click()
  await expect.poll(() => node.evaluate((element) => (element as unknown as { style: { transform: string } }).style.transform)).toBe(original)
})

test('retains connection ports and moves smoothly when dragging past the connected node', async ({ page }) => {
  await page.goto('/projects/headlamp/threat-scenarios/ts-01?view=graph')
  const graph = page.getByRole('region', { name: 'Relation graph' })
  const node = graph.locator('.react-flow__node[data-id="attack-paths:ap-02"]')
  const button = node.getByRole('button')
  const edgeSelector = '.react-flow__edge[data-id="attack-paths:ap-02->threat-scenarios:ts-01"] .react-flow__edge-path'
  await expect(button).toBeVisible()
  const edgeIds = await graph.locator('.react-flow__edge').evaluateAll((elements) => elements.map((element) => element.getAttribute('data-id')))
  function portOffset() {
    // Read both positions in the same frame while the graph is moving.
    return node.evaluate((element, selector) => {
      const transform = (element as HTMLElement).style.transform
      const position = transform.match(/translate\(([-\d.]+)px,\s*([-\d.]+)px\)/)!
      const path = element.closest('.react-flow')!.querySelector(selector)!.getAttribute('d')!
      const start = path.match(/^M\s*([-\d.]+)[ ,]([-\d.]+)/)!
      return { x: Number(position[1]), offsetX: Number(start[1]) - Number(position[1]), offsetY: Number(start[2]) - Number(position[2]) }
    }, edgeSelector)
  }
  const initial = await portOffset()
  const box = (await button.boundingBox())!
  await page.mouse.move(box.x + 20, box.y + box.height / 2)
  await page.mouse.down()
  let previousX = initial.x
  for (let step = 1; step <= 12; step++) {
    await page.mouse.move(box.x + 20 + step * 40, box.y + box.height / 2 - step * 4, { steps: 3 })
    const position = await portOffset()
    expect(position.x).toBeGreaterThan(previousX)
    expect(position.offsetX).toBeCloseTo(initial.offsetX, 0)
    expect(position.offsetY).toBeCloseTo(initial.offsetY, 0)
    previousX = position.x
  }
  await page.mouse.up()
  // Drag stop commits the saved node positions and can briefly rerender its edges.
  await expect(graph.locator(edgeSelector)).toBeAttached()
  const final = await portOffset()
  expect(final.x).toBeGreaterThan(380)
  expect(final.offsetX).toBeCloseTo(initial.offsetX, 0)
  expect(final.offsetY).toBeCloseTo(initial.offsetY, 0)
  expect(await graph.locator('.react-flow__edge').evaluateAll((elements) => elements.map((element) => element.getAttribute('data-id')))).toEqual(edgeIds)
  await expect(graph.getByRole('button', { name: /Attack path AP-2 Malicious.*Risk 4/ })).toBeVisible()
  await expect(page.getByRole('complementary', { name: 'Selected graph element' })).toHaveCount(0)
})


for (const [type, id, from] of [
  ['items', 'i-01', 'items/i-01'],
  ['assets', 'a-01', 'items/i-01'],
  ['damage-scenarios', 'ds-01', 'threat-scenarios/ts-01'],
  ['threat-scenarios', 'ts-01', 'threat-scenarios/ts-01'],
  ['attack-paths', 'ap-02', 'threat-scenarios/ts-01'],
] as const) {
  for (const minimal of [false, true]) test(`opens ${type} directly from its graph ID (minimal=${minimal})`, async ({ page }) => {
    await page.goto(`/projects/headlamp/${from}?view=graph${minimal ? '&graphMode=minimal' : ''}&filter=open`)
    const graph = page.getByRole('region', { name: 'Relation graph' })
    const link = graph.locator(`.react-flow__node[data-id="${type}:${id}"]`).getByRole('link')
    await expect(link).toBeVisible()
    if (type !== 'items') await expect(link).toHaveText(/^(AS|DS|TS|AP)-\d+$/)
    const path = `/projects/headlamp/${type}/${id}?filter=open${type === 'damage-scenarios' ? '&itemId=i-01' : ''}`
    await expect(link).toHaveAttribute('href', path)
    await link.focus()
    await expect(link).toBeFocused()
    await page.keyboard.press('Enter')
    await expect(page).toHaveURL(url => url.pathname + url.search === path)
    const selected = page.getByRole('navigation', { name: 'Project elements' }).locator('[aria-current=page]')
    await expect(selected).toHaveAttribute('href', new RegExp(`/projects/headlamp/${type}/${id}(?:[?]|$)`))
    await expect(graph).toHaveCount(0)
  })
}

test('clicks IDs in full view without opening the inspector and ignores dragging a link', async ({ page }, testInfo) => {
  await page.goto('/projects/headlamp/threat-scenarios/ts-01?view=graph')
  const graph = page.getByRole('region', { name: 'Relation graph' })
  const link = graph.locator('.react-flow__node[data-id="attack-paths:ap-02"]').getByRole('link', { name: 'AP-2 Malicious device on the OBD-II connector' })
  await expect(link).toBeVisible()
  const box = (await link.boundingBox())!
  await page.mouse.move(box.x + 10, box.y + box.height / 2)
  await page.mouse.down()
  await page.mouse.move(box.x + 40, box.y + box.height / 2, { steps: 6 })
  await page.mouse.up()
  await expect(page).toHaveURL(/threat-scenarios\/ts-01\?view=graph$/)
  await expect(page.getByRole('complementary', { name: 'Selected graph element' })).toHaveCount(0)
  await page.screenshot({ path: testInfo.outputPath('graph-title-links.png'), fullPage: true, animations: 'disabled' })
  await link.click()
  await expect(page).toHaveURL(/attack-paths\/ap-02$/)
  await expect(page.getByRole('heading', { name: /Malicious device on the OBD-II connector/ })).toBeVisible()
  await page.screenshot({ path: testInfo.outputPath('graph-link-destination.png'), fullPage: true, animations: 'disabled' })
  await expect(page.getByRole('complementary', { name: 'Selected graph element' })).toHaveCount(0)
})


for (const minimal of [false, true]) test(`double-click focuses a node within the graph (minimal=${minimal})`, async ({ page }) => {
  await page.goto(`/projects/headlamp/threat-scenarios/ts-01?view=graph${minimal ? '&graphMode=minimal' : ''}&filter=open`)
  const graph = page.getByRole('region', { name: 'Relation graph' })
  const node = graph.locator('.react-flow__node[data-id="attack-paths:ap-02"]')
  await node.getByRole('button').dblclick({ position: { x: 20, y: 30 }, delay: 250 })
  await expect(page).toHaveURL(new RegExp(`/attack-paths/ap-02\\?view=graph${minimal ? '&graphMode=minimal' : ''}&filter=open$`))
  await expect(graph).toBeVisible()
  await expect(graph.locator('.react-flow__node')).toHaveCount(2)
  await expect(page.getByRole('complementary', { name: 'Selected graph element' })).toHaveCount(0)
  await expect(graph.locator('.react-flow__node[data-id="attack-paths:ap-02"]').getByRole('button')).toHaveAttribute('aria-pressed', 'true')
})
