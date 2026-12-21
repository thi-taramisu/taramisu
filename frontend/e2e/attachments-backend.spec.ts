import { readFile } from 'node:fs/promises'
import { expect, test } from './fixtures.js'

const projectId = 'c55ef56a-b30b-4ce0-a0af-f85b9151f051'
const itemId = '159ffd3c-3e84-4b6a-84fa-d41b89993b84'
const base = `/api/v1/projects/${projectId}`

test('uploads and downloads real-route attachments in the correct scope', async ({ page }) => {
  await page.setViewportSize({ width: 1536, height: 1000 })
  await page.addInitScript(() => localStorage.setItem('taramisu.language', 'en'))
  let role = 'OWNER'
  await page.route(`**${base}`, route => route.fulfill({ json: { id: projectId, name: 'Lighting', role } }))
  await page.route(new RegExp(`${base}/item-definitions(?:/${itemId})?(?:\\?.*)?$`), route => {
    const item = { id: itemId, tara_project_id: projectId, name: 'Headlamp', display_id: 'IT-1', version: 1, scope_type: 'ITEM' }
    return route.fulfill({ json: new URL(route.request().url()).pathname.endsWith(itemId) ? item : [item] })
  })
  await page.route(/\/api\/v1\/item-definitions\/[^/]+\//, route => route.fulfill({ json: [] }))
  const metadata = { id: 'pdf-id', project_id: projectId, file_name: 'notes.txt', content_type: 'text/plain', size_bytes: 5, uploaded_by: 'user-id', created_at: '2026-01-01T10:00:00Z' }
  let stored = false
  let rejectUpload = false
  await page.route(new RegExp(`${base}/item-definitions/${itemId}/attachments(?:/pdf-id)?(?:\\?.*)?$`), async route => {
    expect(route.request().headers().authorization).toBe('Bearer e2e-session')
    const member = new URL(route.request().url()).pathname.endsWith('/pdf-id')
    switch (route.request().method()) {
      case 'POST':
        expect(route.request().headers()['content-type']).toMatch(/^multipart\/form-data; boundary=/)
        expect(route.request().postData()).toContain('name="file"; filename="notes.txt"')
        if (rejectUpload) return route.fulfill({ status: 403 })
        stored = true
        return route.fulfill({ status: 201, json: metadata })
      case 'DELETE':
        expect(member).toBe(true)
        stored = false
        return route.fulfill({ status: 204 })
      default:
        return member ? route.fulfill({ body: 'hello', contentType: 'text/plain' }) : route.fulfill({ json: stored ? [metadata] : [] })
    }
  })
  await page.route(new RegExp(`${base}/attachments(?:\\?.*)?$`), route => route.fulfill({ json: [{ ...metadata, id: 'root-file', file_name: 'project.txt' }] }))
  await page.goto(`/projects/${projectId}/items/${itemId}`)
  const panel = page.getByRole('region', { name: 'Attachments', exact: true })
  const picker = panel.getByLabel('Choose attachment')
  await picker.setInputFiles({ name: 'bad.zip', mimeType: 'application/zip', buffer: Buffer.from('bad') })
  await expect(panel.getByRole('alert')).toHaveText('This file type is not supported.')
  await picker.setInputFiles({ name: 'large.txt', mimeType: 'text/plain', buffer: Buffer.alloc(10 * 1024 * 1024 + 1) })
  await expect(panel.getByRole('alert')).toHaveText('The file exceeds 10 MiB.')
  const file = { name: 'notes.txt', mimeType: 'text/plain', buffer: Buffer.from('hello') }
  rejectUpload = true
  await picker.setInputFiles(file)
  await expect(panel.getByRole('alert')).toHaveText('You do not have permission to upload this file.')
  rejectUpload = false
  await picker.setInputFiles(file)
  await expect(panel.getByText('notes.txt', { exact: true })).toBeVisible()
  await expect(panel.getByText(/Uploaded by|user-id/)).toHaveCount(0)
  await panel.getByRole('button', { name: 'Project tree' }).click()
  await expect(panel.getByText('project.txt', { exact: true })).toBeVisible()
  const download = page.waitForEvent('download')
  await panel.getByRole('button', { name: 'Download notes.txt' }).click()
  expect(await readFile(await (await download).path(), 'utf8')).toBe('hello')
  await panel.getByRole('button', { name: 'Delete notes.txt' }).click()
  await page.getByRole('alertdialog').getByRole('button', { name: 'Delete', exact: true }).click()
  await expect(panel.getByText('notes.txt', { exact: true })).toHaveCount(0)
  role = 'VIEWER'
  await page.goto(`/projects/${projectId}`)
  await expect(panel.getByText('project.txt', { exact: true })).toBeVisible()
  await expect(panel.getByRole('button', { name: 'Upload file' })).toHaveCount(0)
  await expect(panel.getByRole('button', { name: 'Delete project.txt' })).toHaveCount(0)
})
