import { readFile } from 'node:fs/promises'
import { expect, test } from '@playwright/test'

test('a project reader can retry a denied backup and download the original file', async ({ page }) => {
  const project = { id: 'motor', name: 'Motor control', role: 'VIEWER', created_at: '2026-01-01' }
  const backup = JSON.stringify({ format_version: 1, project, items: [] })
  await page.route('**/api/v1/projects/motor', route => route.fulfill({ json: project }))
  await page.route('**/motor/export', route => route.fulfill({ contentType: 'application/json', body: backup }))
  await page.route('**/motor/export', route => route.fulfill({ status: 404, json: {} }), { times: 1 })
  await page.goto('/projects/motor/settings')
  const action = page.getByRole('button', { name: 'Export project' })
  await action.click()
  await expect(page.getByRole('alert')).toContainText('access')
  const downloading = page.waitForEvent('download')
  await action.click()
  const result = await downloading
  expect(result.suggestedFilename()).toBe('Motor control.json')
  expect(await readFile(await result.path(), 'utf8')).toBe(backup)
})
