import { expect, test } from './fixtures.js'
import { stubAssetsApi } from './support/assetsApi.ts'
import { stubItemsApi } from './support/itemsApi.ts'
import { stubProjectsApi } from './support/projectsApi.ts'
import { stubThreatScenariosApi } from './support/threatScenariosApi.ts'

test('creates, edits and deletes an item of a project from the backend', async ({ page }) => {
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
  await expect(page.getByRole('menuitem')).toContainText(['Item', 'Asset', 'Damage scenario', 'Threat scenario', 'Attack path'])
  await page.getByRole('menuitem', { name: 'Item' }).click()
  const dialog = page.getByRole('dialog', { name: 'New item' })
  await dialog.getByLabel(/Name/).fill('Brake controller')
  await dialog.getByRole('button', { name: 'Create & open' }).click()
  await expect(page.getByRole('heading', { name: /^Brake controller\s*, Item IT-1$/ })).toBeVisible()
  await expect(tree.getByRole('link', { name: 'IT-1 Brake controller' })).toBeVisible()

  await page.getByLabel(/Boundary/).fill('Brake ECU and its CAN interface')
  await page.getByLabel(/Functions/).fill('Braking on driver request')
  await page.getByRole('radio', { name: 'Component WP-10-01' }).check()
  await page.getByLabel('Architectural design').fill('Brake ECU on the chassis CAN')
  await page.getByRole('button', { name: 'Save', exact: true }).click()
  await expect(page.getByText(/^Item .+ saved$/)).toBeVisible()

  // The values come back from the (stubbed) backend after a reload.
  await page.reload()
  await expect(page.getByLabel(/Boundary/)).toHaveValue('Brake ECU and its CAN interface')
  await expect(page.getByLabel(/Functions/)).toHaveValue('Braking on driver request')
  await expect(page.getByRole('radio', { name: 'Component WP-10-01' })).toBeChecked()
  await expect(page.getByLabel('Architectural design')).toHaveValue('Brake ECU on the chassis CAN')
  await page.getByRole('link', { name: 'Assets 0' }).click()
  await expect(page.getByText('No assets yet.')).toBeVisible()

  await page.getByRole('button', { name: 'Delete item' }).click()
  await page.getByRole('alertdialog').getByRole('button', { name: 'Delete item' }).click()
  await expect(tree.getByRole('link', { name: 'IT-1 Brake controller' })).toHaveCount(0)
})
