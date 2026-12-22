import { expect, test } from './fixtures.js'
import { stubAssetsApi } from './support/assetsApi.ts'
import { stubDamageScenariosApi } from './support/damageScenariosApi.ts'
import { stubItemsApi } from './support/itemsApi.ts'
import { stubProjectsApi } from './support/projectsApi.ts'
import { stubThreatLinksApi, stubThreatScenariosApi } from './support/threatScenariosApi.ts'

test.describe('Coverage of the project page', () => {
  test('returns to the selected step when going back from an element', async ({ page }) => {
    await page.goto('/projects/headlamp')
    await page.getByRole('button', { name: /^Attack paths(?!:)/ }).click()
    await page.getByRole('region', { name: 'Rate the feasibility of attack paths' }).getByRole('link', { name: /^AP-12 / }).click()
    await expect(page).toHaveURL(/\/attack-paths\/ap-12\/rating$/)

    await page.goBack()
    await expect(page.getByRole('region', { name: 'Rate the feasibility of attack paths' })).toBeVisible()
  })

  test('follows the changes in a project from the backend', async ({ page }) => {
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
    await page.getByRole('link', { name: 'Brake system', exact: true }).click()
    await expect(page.getByText('This project has no items yet.')).toBeVisible()

    const tree = page.getByRole('navigation', { name: 'Project elements' })
    async function create(type: string, name: string) {
      await tree.getByRole('button', { name: 'New' }).click()
      await page.getByRole('menuitem', { name: type, exact: true }).click()
      await page.getByRole('dialog').getByLabel(/Name/).fill(name)
      await page.getByRole('dialog').getByRole('button', { name: 'Create & open' }).click()
      await expect(page.getByRole('heading', { name: new RegExp(`^${name}`) })).toBeVisible()
    }
    const coverage = page.getByRole('region', { name: 'Coverage' })
    await create('Item', 'Brake controller')
    await tree.getByRole('link', { name: /^Brake system\s*, Project$/ }).click()
    await expect(coverage.getByRole('button', { name: /^Items 1 .*1 open$/ })).toBeVisible()
    await expect(coverage.getByRole('button', { name: /^Assets .*Not started$/ })).toBeVisible()

    await create('Damage scenario', 'Loss of braking')
    await tree.getByRole('link', { name: /^Brake system\s*, Project$/ }).click()
    await coverage.getByRole('button', { name: /^Damage scenarios 1 .*Not started$/ }).click()
    await expect(page.getByRole('region', { name: 'Rate the impact of damage scenarios' }).getByRole('link', { name: /^DS-1 Loss of braking/ })).toBeVisible()

    await page.getByRole('link', { name: 'Risk Overview' }).click()
    await expect(page.getByText('No risks yet.')).toBeVisible()
  })
})
