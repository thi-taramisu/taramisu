import { expect, test } from './fixtures.js'
import { stubProjectsApi } from './support/projectsApi.ts'

test.use({ hasTouch: true, viewport: { width: 390, height: 780 } })

test('explains the partial attack path by touch and keyboard on a narrow screen', async ({ page }) => {
  await stubProjectsApi(page)
  const item = { id: 'item', display_id: 'IT-1', name: 'Headlamp', scope_type: 'ITEM', created_at: '2026-12-01', version: 1 }
  const path = {
    id: 'path', item_definition_id: 'item', display_id: 'AP-1', title: 'Compromised ECU', version: 1,
    initial_rating_method: 'ATTACK_POTENTIAL', is_partial_early_stage: true, attack_steps_and_weaknesses: [],
  }
  await page.route(/\/api\/v1\/item-definitions\/item\/.+/, (route) => {
    const { pathname } = new URL(route.request().url())
    if (pathname.endsWith('/attack-paths')) return route.fulfill({ json: [path] })
    return route.fulfill({ json: pathname.endsWith('/attack-paths/path') ? path : [] })
  })
  await page.route(/\/api\/v1\/projects\/[^/]+\/item-definitions(\/item)?(\?.*)?$/, (route) =>
    route.fulfill({ json: route.request().url().includes('/item-definitions/item') ? item : [item] }))

  await page.goto('/projects')
  await page.getByRole('button', { name: 'Create project', exact: true }).click()
  await page.getByRole('dialog').getByLabel('Project name').fill('Lighting')
  await page.getByRole('dialog').getByRole('button', { name: 'Create', exact: true }).click()
  await page.getByRole('link', { name: 'Lighting', exact: true }).click()
  await page.waitForURL(/\/projects\/[^/]+/)
  await page.goto(`/projects/${new URL(page.url()).pathname.split('/')[2]}/attack-paths/path`)

  const checkbox = page.getByRole('checkbox', { name: 'Partial attack path' })
  const help = page.getByRole('button', { name: 'When is an attack path partial?' })
  const explanation = page.getByRole('dialog')
  await help.tap()
  await expect(explanation).toContainText('Mark a path as partial if steps are missing or imprecise')
  await expect(explanation).toBeInViewport({ ratio: 1 })
  await page.keyboard.press('Escape')
  await expect(explanation).toBeHidden()

  // The help follows the checkbox in the tab order.
  await checkbox.focus()
  await page.keyboard.press('Tab')
  await expect(help).toBeFocused()
  await page.keyboard.press('Enter')
  await expect(explanation).toBeVisible()
  await page.keyboard.press('Escape')
  await expect(help).toBeFocused()
  await expect(checkbox).toBeChecked()
})
