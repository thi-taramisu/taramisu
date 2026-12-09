import { readFile } from 'node:fs/promises'
import { expect, test } from '@playwright/test'

test('a project reader can retry a denied backup and download the original file', async ({ page }) => {
  const project = { id: 'motor', name: 'Motor control', role: 'VIEWER', created_at: '2026-01-01' }
  const backup = JSON.stringify({ format_version: 1, exported_at: project.created_at, project: { id: project.id, name: project.name, description: null, created_at: project.created_at, default_rating_method: null }, items: [] })
  await page.route('**/api/v1/projects/motor', route => route.fulfill({ json: project }))
  let release!: () => void
  const pending = new Promise<void>(resolve => { release = resolve })
  await page.route('**/api/v1/projects/motor/export', async route => {
    await pending
    await route.fulfill({ contentType: 'application/json', body: backup })
  })
  await page.route('**/api/v1/projects/motor/export', route => route.fulfill({ status: 404, json: {} }), { times: 1 })
  await page.goto('/projects/motor/settings')
  const action = page.getByRole('button', { name: 'Export project' })
  await action.click()
  await expect(page.getByRole('alert')).toContainText('access')
  const downloading = page.waitForEvent('download')
  await action.click()
  await expect(page.getByRole('button', { name: 'Exporting…' })).toBeDisabled()
  release()
  const result = await downloading
  expect(result.suggestedFilename()).toBe('Motor control.json')
  expect(await readFile(await result.path(), 'utf8')).toBe(backup)
})

test('keeps German backup and import controls inside a narrow viewport', async ({ page }) => {
  await page.setViewportSize({ width: 320, height: 480 })
  await page.addInitScript(() => localStorage.setItem('taramisu.language', 'de'))
  await page.route('**/api/v1/projects', route => route.fulfill({ json: [] }))
  await page.goto('/projects')
  const trigger = page.getByRole('button', { name: 'Projekt importieren' })
  await expect(trigger).toBeVisible()
  expect((await trigger.boundingBox())!.x + (await trigger.boundingBox())!.width).toBeLessThanOrEqual(320)
  await trigger.click()
  await expect(page.getByRole('dialog')).toBeInViewport({ ratio: 1 })
  await page.route('**/api/v1/projects/motor', route => route.fulfill({ json: {
    id: 'motor', name: 'Motor', role: 'VIEWER', created_at: '2026-01-01',
  } }))
  await page.goto('/projects/motor/settings')
  const action = page.getByRole('button', { name: 'Projekt exportieren' })
  await action.scrollIntoViewIfNeeded()
  await expect(action).toBeInViewport({ ratio: 1 })
})
