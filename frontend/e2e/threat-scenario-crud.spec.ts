import { expect, test } from './fixtures.js'
import { stubAssetsApi } from './support/assetsApi.ts'
import { stubItemsApi } from './support/itemsApi.ts'
import { stubProjectsApi } from './support/projectsApi.ts'
import { stubThreatScenariosApi } from './support/threatScenariosApi.ts'

test('creates, edits and deletes a threat scenario of a project from the backend', async ({ page }) => {
  await stubProjectsApi(page)
  await stubItemsApi(page)
  await stubAssetsApi(page)
  await stubThreatScenariosApi(page)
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
  await expect(page).toHaveURL(/\/items\/[^/]+$/)
  const itemPath = new URL(page.url()).pathname

  await tree.getByRole('button', { name: 'New' }).click()
  await page.getByRole('menuitem', { name: 'Threat scenario' }).click()
  const dialog = page.getByRole('dialog', { name: 'New threat scenario' })
  await expect(dialog.getByLabel('Item')).toHaveText(/Brake controller/)
  await dialog.getByLabel(/Name/).fill('Forged brake pressure')
  await dialog.getByRole('button', { name: 'Create & open' }).click()
  await expect(page.getByRole('heading', { name: /^Forged brake pressure ?, Threat scenario TS-1$/ })).toBeVisible()
  // Unassigned without a damage scenario; threat-scenario-links.spec.ts links one.
  await expect(tree.getByRole('link', { name: 'TS-1 Forged brake pressure' })).toBeVisible()

  await page.getByLabel(/Name/).fill('Forged brake pressure signal')
  await page.getByLabel('Cause of compromise').fill('Spoofing of CAN messages')
  await page.getByLabel('Elicitation').selectOption('STRIDE')
  await page.getByRole('button', { name: 'Save', exact: true }).click()
  await expect(page.getByText(/^Threat scenario .+ saved$/)).toBeVisible()

  // The values come back from the (stubbed) backend after a reload.
  await page.reload()
  await expect(page.getByLabel(/Name/)).toHaveValue('Forged brake pressure signal')
  await expect(page.getByLabel('Cause of compromise')).toHaveValue('Spoofing of CAN messages')
  await expect(page.getByLabel('Elicitation')).toHaveValue('STRIDE')

  // Someone else changes the threat scenario meanwhile: saving the shown version is rejected.
  const itemId = itemPath.split('/').pop()
  const scenarioId = new URL(page.url()).pathname.split('/').pop()
  const changedElsewhere = await page.evaluate(async ([item, id]) => {
    const response = await fetch(`/api/v1/item-definitions/${item}/threat-scenarios/${id}`, {
      method: 'PATCH',
      headers: { 'Content-Type': 'application/json', 'If-Match': '"2"' },
      body: JSON.stringify({ technical_notes: 'Changed elsewhere' }),
    })
    return response.status
  }, [itemId, scenarioId])
  expect(changedElsewhere).toBe(200)
  await page.getByLabel('Technical notes').fill('Needs access to the CAN bus')
  await page.getByRole('button', { name: 'Save', exact: true }).click()
  await expect(page.getByRole('alert')).toHaveText(/This record has changed/)

  await page.reload()
  await expect(page.getByLabel('Technical notes')).toHaveValue('Changed elsewhere')
  await page.getByRole('button', { name: 'Delete threat scenario' }).click()
  await page.getByRole('alertdialog').getByRole('button', { name: 'Delete threat scenario' }).click()
  await expect(page).toHaveURL(itemPath)
  await expect(tree.getByRole('link', { name: /Forged brake pressure/ })).toHaveCount(0)
})
