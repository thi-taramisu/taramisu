import { expect, test } from './fixtures.js'
import { stubProjectsApi } from './support/projectsApi.ts'

test('focuses each new attack path step and keeps it in view', async ({ page }) => {
  await stubProjectsApi(page)
  const item = { id: 'item', display_id: 'IT-1', name: 'Headlamp', scope_type: 'ITEM', created_at: '2026-12-01', version: 1 }
  const path = {
    id: 'path', item_definition_id: 'item', display_id: 'AP-1', title: 'Compromised ECU', version: 1,
    initial_rating_method: 'ATTACK_POTENTIAL', is_partial_early_stage: false,
    // Long enough that a new step starts below the visible part.
    attack_steps_and_weaknesses: Array.from({ length: 25 }, (_, index) => ({ description: `Stored step ${index + 1}` })),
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

  const add = page.getByRole('button', { name: 'Add step' })
  const step = (number: number) => page.getByRole('textbox', { name: `Step ${number}`, exact: true })
  await expect(step(25)).not.toBeInViewport()

  await add.click()
  await expect(step(26)).toBeFocused()
  await expect(step(26)).toBeInViewport({ ratio: 1 })
  await page.keyboard.type('By pointer')

  // The key that activates the button must not end up in the field.
  await add.press('Enter')
  await expect(step(27)).toBeFocused()
  await expect(step(27)).toBeInViewport({ ratio: 1 })
  await expect(step(27)).toHaveValue('')
  await page.keyboard.type('By Enter')

  await add.press('Space')
  await expect(step(28)).toBeFocused()
  await expect(step(28)).toBeInViewport({ ratio: 1 })
  await expect(step(28)).toHaveValue('')
  await expect(step(26)).toHaveValue('By pointer')
  await expect(step(27)).toHaveValue('By Enter')
})
