import { expect, test } from './fixtures.js'
import { stubItemsApi } from './support/itemsApi.ts'
import { stubProjectsApi } from './support/projectsApi.ts'

test('creates, renames and deletes a project', async ({ page }) => {
  await stubProjectsApi(page)
  await stubItemsApi(page)
  await page.goto('/projects')
  await page.getByRole('button', { name: 'Create Project', exact: true }).click()
  const dialog = page.getByRole('dialog')
  await dialog.getByLabel('Project name').fill('Brake system')
  await dialog.getByRole('button', { name: 'Create', exact: true }).click()

  // Every project opens its workspace; the settings are linked in its header.
  await page.getByRole('link', { name: 'Open Brake system', exact: true }).click()
  await page.getByRole('banner').getByRole('link', { name: 'Settings' }).click()
  await expect(page.getByRole('banner')).toContainText('Brake system')
  await page.getByLabel('Name').fill('Brake controller')
  await page.getByLabel('Description').fill('TARA of the brake controller')
  await page.getByRole('button', { name: 'Save' }).click()
  await expect(page.getByRole('region', { name: /^Notifications/ }).getByText('Project “Brake controller” saved')).toBeVisible()
  await expect(page.getByRole('banner')).toContainText('Brake controller')

  await page.getByRole('link', { name: '← Back' }).click()
  await expect(page).toHaveURL(/\/projects\/[^/]+$/)
  await page.getByRole('banner').getByRole('link', { name: 'Projects' }).click()
  const row = page.getByRole('link', { name: 'Open Brake controller', exact: true })
  await expect(row).toContainText('TARA of the brake controller')

  await page.getByRole('button', { name: 'Actions for Brake controller' }).click()
  await page.getByRole('menuitem', { name: 'Delete Project' }).click()
  const confirm = page.getByRole('alertdialog')
  await confirm.getByRole('button', { name: 'Delete Project' }).click()
  await confirm.getByRole('textbox').fill('Brake controller')
  await confirm.getByRole('button', { name: 'Delete Project' }).click()
  await expect(row).toHaveCount(0)
})
