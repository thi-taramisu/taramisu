import { expect, test } from './fixtures.js'
import { stubItemsApi } from './support/itemsApi.ts'
import { stubProjectsApi } from './support/projectsApi.ts'

test('creates, renames and deletes a project', async ({ page }) => {
  await stubProjectsApi(page)
  await stubItemsApi(page)
  await page.goto('/projects')
  await page.getByRole('button', { name: 'Create project', exact: true }).click()
  const dialog = page.getByRole('dialog')
  await dialog.getByLabel('Project name').fill('Brake system')
  await dialog.getByRole('button', { name: 'Create', exact: true }).click()

  // Every project opens its workspace; the settings are linked in its sidebar.
  await page.getByRole('link', { name: 'Open project – Brake system', exact: true }).press('Enter')
  await page.locator('#main-sidebar').getByRole('link', { name: 'Settings' }).click()
  await expect(page.getByRole('banner')).toContainText('Brake system')
  await page.getByLabel('Name').fill('Brake controller')
  await page.getByLabel('Description').fill('TARA of the brake controller')
  await page.getByRole('button', { name: 'Save' }).click()
  await expect(page.getByText('Project “Brake controller” saved')).toBeVisible()
  await expect(page.getByRole('banner')).toContainText('Brake controller')

  await page.getByRole('banner').getByRole('link', { name: 'Brake controller' }).click()
  await expect(page).toHaveURL(/\/projects\/[^/]+$/)
  await page.getByRole('banner').getByRole('link', { name: 'Projects' }).click()
  // The workspace links the project by the same name in the tree and the breadcrumbs, so wait until it is left.
  await expect(page.getByRole('heading', { name: 'All projects', exact: true })).toBeVisible()
  const row = page.getByRole('link', { name: 'Brake controller', exact: true })
  await expect(row).toContainText('TARA of the brake controller')

  await page.getByRole('button', { name: 'Actions for Brake controller' }).click()
  await page.getByRole('menuitem', { name: 'Delete project' }).click()
  const confirm = page.getByRole('alertdialog')
  await confirm.getByRole('button', { name: 'Delete project' }).click()
  await confirm.getByRole('textbox').fill('Brake controller')
  await confirm.getByRole('button', { name: 'Delete project' }).click()
  await expect(row).toHaveCount(0)
})
