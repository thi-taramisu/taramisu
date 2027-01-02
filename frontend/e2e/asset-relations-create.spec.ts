import { expect, test } from './fixtures.js'
import { stubAssetsApi } from './support/assetsApi.ts'
import { stubDamageScenariosApi } from './support/damageScenariosApi.ts'
import { stubItemsApi } from './support/itemsApi.ts'
import { stubProjectsApi } from './support/projectsApi.ts'
import { stubThreatScenariosApi } from './support/threatScenariosApi.ts'

test('creates a damage scenario from the Relations tab once the asset has a property', async ({ page }) => {
  await stubProjectsApi(page)
  await stubItemsApi(page)
  await stubAssetsApi(page)
  await stubThreatScenariosApi(page)
  await stubDamageScenariosApi(page)
  let assetId = ''
  const links: Record<string, unknown>[] = []
  await page.route(/\/api\/v1\/item-definitions\/[^/]+\/damage-scenario-asset-properties(\?.*)?$/, (route) => {
    if (route.request().method() === 'GET') return route.fulfill({ json: links })
    const link = { ...route.request().postDataJSON(), id: crypto.randomUUID(), version: 1, asset_id: assetId }
    links.push(link)
    return route.fulfill({ status: 201, json: link })
  })

  await page.goto('/projects')
  await page.getByRole('button', { name: 'Create project', exact: true }).click()
  await page.getByRole('dialog').getByLabel('Project name').fill('Brake system')
  await page.getByRole('dialog').getByRole('button', { name: 'Create', exact: true }).click()
  await page.getByRole('link', { name: 'Brake system', exact: true }).click()
  const tree = page.getByRole('navigation', { name: 'Project elements' })
  await tree.getByRole('button', { name: 'New' }).click()
  await page.getByRole('menuitem', { name: 'Item' }).click()
  await page.getByRole('dialog').getByLabel(/Name/).fill('Brake controller')
  await page.getByRole('dialog').getByRole('button', { name: 'Create & open' }).click()
  await page.getByRole('link', { name: 'Assets 0' }).click()
  await page.getByRole('button', { name: 'Add asset' }).click()
  await page.getByRole('dialog').getByLabel(/Name/).fill('Pressure signal')
  await page.getByRole('dialog').getByRole('button', { name: 'Create & open' }).click()
  await expect(page.getByRole('heading', { name: 'Pressure signal' })).toBeVisible()
  assetId = new URL(page.url()).pathname.split('/')[4]

  // Without a property, the action is unavailable and says why.
  await page.getByRole('link', { name: 'Relations 0' }).click()
  await page.getByRole('button', { name: 'Add damage scenario' }).click()
  const picker = page.getByRole('dialog', { name: 'Add damage scenario' })
  await expect(picker.getByRole('alert')).toContainText('Declare a cybersecurity property on the Definition tab first.')
  await expect(picker.getByRole('button', { name: /Create new damage scenario/ })).toBeDisabled()
  await page.keyboard.press('Escape')

  await page.getByRole('link', { name: 'Definition', exact: true }).click()
  await page.getByRole('checkbox', { name: /Integrity/ }).check()
  await page.getByRole('button', { name: 'Save', exact: true }).click()
  await page.getByRole('link', { name: 'Next: Relations' }).click()
  await page.getByRole('button', { name: 'Add damage scenario' }).click()
  await picker.getByRole('button', { name: /Create new damage scenario/ }).click()
  const create = page.getByRole('dialog', { name: 'New damage scenario' })
  await create.getByLabel(/Name/).fill('Brakes fail')
  await expect(create.getByRole('button', { name: 'AS-1 Integrity', pressed: true })).toBeVisible()
  await create.getByRole('button', { name: 'Create & open' }).click()
  await expect(page.getByRole('heading', { name: /^Brakes fail/ })).toBeVisible()
  expect(links).toHaveLength(1)

  // The link is saved: the tree nests the scenario below the asset, whose Relations tab lists it.
  await page.reload()
  await tree.getByRole('link', { name: 'AS-1 Pressure signal' }).click()
  await page.getByRole('link', { name: 'Relations 1' }).click()
  await expect(page.getByRole('region', { name: 'Damage scenarios' }).getByRole('link', { name: 'Brakes fail' })).toBeVisible()
})
