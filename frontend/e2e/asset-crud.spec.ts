import { expect, test } from './fixtures.js'
import { stubAssetsApi } from './support/assetsApi.ts'
import { stubItemsApi } from './support/itemsApi.ts'
import { stubProjectsApi } from './support/projectsApi.ts'
import { stubThreatScenariosApi } from './support/threatScenariosApi.ts'

test('creates, edits and deletes an asset of a project from the backend', async ({ page }) => {
  await stubProjectsApi(page)
  await stubItemsApi(page)
  await stubAssetsApi(page)
  await stubThreatScenariosApi(page)
  await page.route(/\/api\/v1\/item-definitions\/[^/]+\/(damage-scenarios|damage-scenario-asset-properties)(\?.*)?$/, (route) => route.fulfill({ json: [] }))
  await page.goto('/projects')
  await page.getByRole('button', { name: 'Create project', exact: true }).click()
  await page.getByRole('dialog').getByLabel('Project name').fill('Brake system')
  await page.getByRole('dialog').getByRole('button', { name: 'Create', exact: true }).click()
  await page.getByRole('link', { name: 'Open project – Brake system', exact: true }).click()

  const tree = page.getByRole('navigation', { name: 'Project elements' })
  await tree.getByRole('button', { name: 'New' }).click()
  await page.getByRole('menuitem', { name: 'Item' }).click()
  await page.getByRole('dialog', { name: 'New item' }).getByLabel(/Name/).fill('Brake controller')
  await page.getByRole('dialog', { name: 'New item' }).getByRole('button', { name: 'Create & open' }).click()

  await page.getByRole('link', { name: 'Assets 0' }).click()
  await page.getByRole('button', { name: 'Add asset' }).click()
  const dialog = page.getByRole('dialog', { name: 'New asset' })
  await dialog.getByLabel(/Name/).fill('Brake pressure signal')
  await dialog.getByRole('checkbox', { name: 'Integrity' }).check()
  await dialog.getByRole('button', { name: 'Create & open' }).click()
  await expect(page.getByRole('heading', { name: 'Brake pressure signal' })).toBeVisible()
  await expect(tree.getByRole('link', { name: 'AS-1 Brake pressure signal' })).toBeVisible()

  await page.getByLabel(/Name/).fill('Brake pressure')
  await page.getByLabel('Identification source').selectOption('CATALOGUE')
  await page.getByRole('checkbox', { name: /Availability/ }).check()
  await page.getByLabel('Availability description').fill('No braking without the signal')
  await page.getByRole('button', { name: 'Save', exact: true }).click()
  await expect(page.getByText(/^Asset .+ saved$/)).toBeVisible()

  // The values come back from the (stubbed) backend after a reload.
  await page.reload()
  await expect(page.getByLabel(/Name/)).toHaveValue('Brake pressure')
  await expect(page.getByLabel('Identification source')).toHaveValue('CATALOGUE')
  await expect(page.getByRole('checkbox', { name: /Integrity/ })).toBeChecked()
  await expect(page.getByLabel('Availability description')).toHaveValue('No braking without the signal')
  await page.getByRole('link', { name: 'Relations 0' }).click()
  await expect(page.getByRole('region', { name: 'Damage scenarios' })).toBeVisible()

  await page.getByRole('button', { name: 'Delete asset' }).click()
  await page.getByRole('alertdialog').getByRole('button', { name: 'Delete asset' }).click()
  await expect(page.getByRole('link', { name: 'Assets 0' })).toBeVisible()
  await expect(tree.getByRole('link', { name: 'Brake pressure' })).toHaveCount(0)
})
