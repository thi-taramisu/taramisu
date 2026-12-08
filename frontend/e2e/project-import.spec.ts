import { expect, test } from '@playwright/test'
import { stubProjectsApi } from './support/projectsApi.ts'

test('opens the imported project and allows retry after an unsupported version', async ({ page }) => {
  await stubProjectsApi(page)
  let releaseImport!: () => void
  const pendingImport = new Promise<void>(resolve => { releaseImport = resolve })
  const project = { id: 'new-id', name: 'Brake system', description: '', role: 'OWNER', created_at: '2026-01-01' }
  await page.route('**/api/v1/projects/new-id', route => route.fulfill({ json: project }))
  await page.route('**/api/v1/projects/import', async route => {
    const body = route.request().postDataJSON()
    if (body.format_version === 2) {
      return route.fulfill({ status: 422, json: { detail: 'validation failed' } })
    }
    if (!body.project.name) return route.fulfill({
      status: 422, json: { detail: 'validation failed', errors: [{ location: 'body.project.name' }] },
    })
    expect(body.project.name).toBe(project.name)
    await pendingImport
    return route.fulfill({ status: 201, json: project })
  })
  await page.goto('/projects')
  await page.getByRole('button', { name: 'Import project' }).click()
  const dialog = page.getByRole('dialog')
  const submit = dialog.getByRole('button', { name: 'Import project' })
  await expect(submit).toBeDisabled()
  for (const [version, name] of [[2, project.name], [1, ''], [1, project.name]] as const) {
    await dialog.getByLabel('Project file').setInputFiles({
      name: 'backup.json', mimeType: 'application/json',
      buffer: Buffer.from(JSON.stringify({ format_version: version, project: { name } })),
    })
    await submit.click()
    if (!name) await expect(page.getByRole('alert')).toContainText('project.name')
    if (version === 2) await expect(page.getByRole('alert')).toHaveText('This server does not support the file’s format version.')
  }
  await expect(dialog.getByRole('button', { name: 'Importing…' })).toBeDisabled()
  releaseImport()
  await expect(page).toHaveURL(/\/projects\/new-id$/)
  await expect(page.getByRole('banner')).toContainText(project.name)
})

test('keeps the picker usable after local validation, access and offline errors', async ({ page, context }) => {
  await page.route('**/api/v1/projects', route => route.fulfill({ status: 500, json: {} }))
  await page.goto('/projects')
  await page.getByRole('button', { name: 'Import project' }).click()
  const dialog = page.getByRole('dialog')
  const picker = dialog.getByLabel('Project file', { exact: true })
  const submit = dialog.getByRole('button', { name: 'Import project' })
  await picker.setInputFiles({ name: 'bad.json', mimeType: 'application/json', buffer: Buffer.from('{') })
  await submit.click()
  await expect(picker).toHaveAttribute('aria-invalid', 'true')
  await expect(picker).toHaveAccessibleDescription(/Choose a valid project JSON file/)
  await picker.setInputFiles({ name: 'backup.json', mimeType: 'application/json', buffer: Buffer.from('{}') })
  await page.route('**/api/v1/projects/import', route => route.fulfill({ status: 403, json: {} }), { times: 1 })
  await submit.click()
  await expect(dialog.getByRole('alert')).toContainText('access')
  await context.setOffline(true)
  await submit.click()
  await expect(dialog.getByRole('alert')).toContainText('Import failed')
  await page.keyboard.press('Escape')
  await expect(dialog).toBeHidden()
})
