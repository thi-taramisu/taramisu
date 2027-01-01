import { expect, test } from './fixtures.js'
import { stubAssetsApi } from './support/assetsApi.ts'
import { stubDamageScenariosApi } from './support/damageScenariosApi.ts'
import { stubItemsApi } from './support/itemsApi.ts'
import { stubProjectsApi } from './support/projectsApi.ts'
import { stubThreatLinksApi, stubThreatScenariosApi } from './support/threatScenariosApi.ts'

test('links a damage scenario to a threat scenario of a project from the backend and unlinks it again', async ({ page }) => {
  await stubProjectsApi(page)
  await stubItemsApi(page)
  await stubAssetsApi(page)
  await stubThreatScenariosApi(page)
  await stubDamageScenariosApi(page)
  await stubThreatLinksApi(page)
  await page.goto('/projects')
  await page.getByRole('button', { name: 'Create project', exact: true }).click()
  await page.getByRole('dialog').getByLabel('Project name').fill('Brake system')
  await page.getByRole('dialog').getByRole('button', { name: 'Create', exact: true }).click()
  await page.getByRole('link', { name: 'Open project – Brake system', exact: true }).click()

  const tree = page.getByRole('navigation', { name: 'Project elements' })
  async function create(type: string, name: string) {
    await tree.getByRole('button', { name: 'New' }).click()
    await page.getByRole('menuitem', { name: type, exact: true }).click()
    await page.getByRole('dialog').getByLabel(/Name/).fill(name)
    await page.getByRole('dialog').getByRole('button', { name: 'Create & open' }).click()
  }
  await create('Item', 'Brake controller')
  await expect(page.getByRole('heading', { name: /^Brake controller\s*, Item IT-1$/ })).toBeVisible()
  await create('Damage scenario', 'Loss of braking')
  await expect(page.getByRole('heading', { name: /^Loss of braking/ })).toBeVisible()
  // Created on the item's page, so the dialog does not start linked to the damage scenario.
  await tree.getByRole('link', { name: 'IT-1 Brake controller', exact: true }).click()
  await expect(page.getByRole('heading', { name: /^Brake controller\s*, Item IT-1$/ })).toBeVisible()
  await create('Threat scenario', 'Forged brake pressure')
  await expect(page.getByRole('heading', { name: /^Forged brake pressure/ })).toBeVisible()

  const breadcrumbs = page.getByRole('navigation', { name: 'Breadcrumbs' })
  // Without a damage scenario the threat scenario is unassigned and has no risk values.
  await expect(breadcrumbs.getByText('Unassigned')).toBeVisible()
  await page.getByRole('link', { name: /^Risks/ }).click()
  const missing = page.getByRole('list', { name: 'Missing for risk values' })
  await expect(missing.getByRole('listitem')).toHaveText(['No damage scenario is linked yet.', 'No attack path is linked yet.'])

  await page.getByRole('link', { name: /^Relations/ }).click()
  const damage = page.getByRole('region', { name: 'Damage scenarios' })
  await damage.getByRole('button', { name: 'Add damage scenario' }).click()
  await page.getByRole('dialog', { name: 'Add damage scenario' }).getByRole('button', { name: /DS-1 Loss of braking/ }).click()
  await expect(damage.getByRole('link', { name: 'Loss of braking' })).toBeVisible()
  // The damage scenario has no asset, so it stays unassigned and the threat scenario is listed below it.
  await expect(breadcrumbs.getByRole('listitem')).toContainText(['Brake controller', 'Unassigned', 'DS-1 Loss of braking', 'TS-1 Forged brake pressure'])

  // The link comes back from the (stubbed) backend after a reload and counts for the risks.
  await page.reload()
  await expect(damage.getByRole('link', { name: 'Loss of braking' })).toBeVisible()
  await page.getByRole('link', { name: /^Risks/ }).click()
  await expect(missing.getByRole('listitem')).toHaveText(['No attack path is linked yet.'])

  await page.getByRole('link', { name: /^Relations/ }).click()
  await damage.getByRole('button', { name: /^Remove link to DS-1/ }).click()
  await page.getByRole('alertdialog').getByRole('button', { name: 'Remove link' }).click()
  await expect(damage.getByRole('link', { name: 'Loss of braking' })).toHaveCount(0)
  // The project, the item, "Unassigned" and the threat scenario.
  await expect(breadcrumbs.getByRole('listitem')).toHaveCount(4)
  await expect(breadcrumbs.getByText('Unassigned')).toBeVisible()
  await page.reload()
  await expect(damage.getByText('No damage scenarios linked yet.')).toBeVisible()
})
