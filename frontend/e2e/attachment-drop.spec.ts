import { expect, test } from './fixtures.js'

for (const surface of ['tree', 'page', 'attachments'] as const) {
  test(`drops several files on the ${surface} target without uploading invalid files`, async ({ page }, testInfo) => {
    await page.setViewportSize({ width: 1536, height: 1000 })
    await page.goto('/projects/headlamp/assets/a-01')
    const panel = page.getByRole('region', { name: 'Attachments', exact: true })
    await expect(panel.getByText('asset-notes.txt', { exact: true })).toBeVisible()
    const target = surface === 'tree'
      ? page.getByRole('navigation', { name: 'Project elements' }).getByRole('link', { name: 'AS-2 Body control ECU firmware', exact: true }).locator('xpath=ancestor::div[@data-filetree-row]')
      : surface === 'page' ? page.getByRole('main').locator('[data-file-drop-zone]').first()
      : panel.locator('xpath=ancestor::div[@data-file-drop-zone][1]')
    const dataTransfer = await page.evaluateHandle(() => {
      const transfer = new DataTransfer()
      transfer.items.add(new File(['first'], 'first.txt', { type: 'text/plain' }))
      transfer.items.add(new File(['second'], 'second.txt', { type: 'text/plain' }))
      transfer.items.add(new File(['blocked'], 'blocked.exe', { type: 'application/octet-stream' }))
      return transfer
    })
    await target.dispatchEvent('dragover', { dataTransfer })
    await expect(target).toHaveAttribute('data-file-drop', 'active')
    await target.dispatchEvent('drop', { dataTransfer })
    await expect(target).not.toHaveAttribute('data-file-drop', 'active')
    const uploads = page.getByRole('region', { name: 'File uploads' })
    await expect(uploads.getByText('Uploaded', { exact: true })).toHaveCount(2)
    await expect(uploads.getByRole('alert')).toHaveText('Use PDF, PNG, JPEG, GIF, WebP or plain text.')
    if (surface === 'tree') {
      await expect(panel.getByText('first.txt', { exact: true })).toHaveCount(0)
      await panel.getByRole('button', { name: 'Project tree', exact: true }).click()
    }
    await expect(panel.getByText('first.txt', { exact: true })).toBeVisible()
    await expect(panel.getByText('second.txt', { exact: true })).toBeVisible()
    await expect(panel.getByText('blocked.exe', { exact: true })).toHaveCount(0)
    await page.screenshot({ path: testInfo.outputPath(`file-drop-${surface}.png`), fullPage: true })
  })
}
