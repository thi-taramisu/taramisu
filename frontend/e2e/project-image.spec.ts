import { expect, test } from './fixtures.js'
import { stubItemsApi } from './support/itemsApi.ts'
import { stubProjectsApi } from './support/projectsApi.ts'

test.beforeEach(async ({ page }) => {
  await stubProjectsApi(page)
})

const image = {
  name: 'project.png',
  mimeType: 'image/png',
  buffer: Buffer.from('iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mP8/x8AAwMCAO+a9S8AAAAASUVORK5CYII=', 'base64'),
}

test('project image survives dialog close, favoriting, archive and unarchive', async ({ page }) => {
  await page.goto('/projects')
  await page.getByRole('button', { name: 'Create project', exact: true }).click()
  const dialog = page.getByRole('dialog')
  await dialog.getByLabel('Project name').fill('Image project')
  await dialog.getByLabel('Image', { exact: true }).setInputFiles(image)
  await expect(dialog.getByAltText('Preview')).toBeVisible()
  await dialog.getByRole('button', { name: 'Create', exact: true }).click()

  const all = page.locator('section').filter({ has: page.getByRole('heading', { name: 'All projects', exact: true }) })
  const row = all.locator('[data-slot="card"]').filter({ hasText: 'Image project' })
  // The uploaded image, downloaded again from the title image endpoint.
  const source = `data:image/png;base64,${image.buffer.toString('base64')}`
  await expect(row.locator('img')).toHaveAttribute('src', source)
  await expect.poll(() => row.locator('img').evaluate((img) => (img as unknown as { naturalWidth: number }).naturalWidth)).toBeGreaterThan(0)
  await row.getByRole('button', { name: 'Add Image project to favorites' }).click()
  const favorites = page.locator('section').filter({ has: page.getByRole('heading', { name: 'Favorites', exact: true }) })
  const favoriteImage = favorites.locator('[data-slot="card"]').filter({ hasText: 'Image project' }).locator('img')
  await expect(favoriteImage).toHaveAttribute('src', source)
  await row.getByRole('button', { name: 'Actions for Image project' }).click()
  await page.getByRole('menuitem', { name: 'Archive project' }).click()
  await page.getByRole('alertdialog').getByRole('button', { name: 'Archive project' }).click()
  await page.getByRole('button', { name: 'Archive', exact: true }).click()
  await expect(page.locator('main img')).toHaveAttribute('src', source)
  await page.getByRole('button', { name: 'Unarchive Image project', exact: true }).click()
  await page.getByRole('button', { name: 'Projects', exact: true }).click()
  await expect(row.locator('img')).toHaveAttribute('src', source)
  await expect(favoriteImage).toHaveAttribute('src', source)

  await page.getByRole('button', { name: 'Create project', exact: true }).click()
  await expect(dialog.getByAltText('Preview')).toHaveCount(0)
  await dialog.getByLabel('Image', { exact: true }).setInputFiles(image)
  await dialog.getByRole('button', { name: 'Cancel' }).click()
  await page.getByRole('button', { name: 'Create project', exact: true }).click()
  await expect(dialog.getByAltText('Preview')).toHaveCount(0)
})

test('replaces and removes the project image in the settings', async ({ page }) => {
  await stubItemsApi(page)
  await page.goto('/projects')
  await page.getByRole('button', { name: 'Create project', exact: true }).click()
  const dialog = page.getByRole('dialog')
  await dialog.getByLabel('Project name').fill('Settings image')
  await dialog.getByRole('button', { name: 'Create', exact: true }).click()
  await page.getByRole('link', { name: 'Open project – Settings image', exact: true }).click()
  await page.locator('#main-sidebar').getByRole('link', { name: 'Settings' }).click()

  const header = page.getByRole('banner').locator('img[alt=""]')
  await expect(header).toHaveAttribute('src', /^data:image\/svg\+xml[;,]/)
  await page.getByLabel('Image', { exact: true }).setInputFiles(image)
  await page.getByRole('button', { name: 'Save', exact: true }).click()
  const source = `data:image/png;base64,${image.buffer.toString('base64')}`
  await expect(header).toHaveAttribute('src', source)
  await expect(page.getByAltText('Preview')).toHaveAttribute('src', source)

  await page.reload()
  await expect(page.getByAltText('Preview')).toHaveAttribute('src', source)
  await page.getByRole('button', { name: 'Remove', exact: true }).click()
  await page.getByRole('button', { name: 'Save', exact: true }).click()
  await expect(header).toHaveAttribute('src', /^data:image\/svg\+xml[;,]/)
  await expect(page.getByAltText('Preview')).toHaveCount(0)
})

test('renders the same generated image in the list and favorites', async ({ page }) => {
  await page.goto('/projects')
  await page.getByRole('button', { name: 'Create project', exact: true }).click()
  const dialog = page.getByRole('dialog')
  await dialog.getByLabel('Project name').fill('Generated cover')
  await dialog.getByRole('button', { name: 'Create', exact: true }).click()

  const all = page.locator('section').filter({ has: page.getByRole('heading', { name: 'All projects', exact: true }) })
  const row = all.locator('[data-slot="card"]').filter({ hasText: 'Generated cover' })
  const generated = row.locator('img')
  await expect(generated).toHaveAttribute('alt', '')
  await expect(generated).toHaveAttribute('src', /^data:image\/svg\+xml[;,]/)
  await expect.poll(() => generated.evaluate((img) => (img as unknown as { naturalWidth: number }).naturalWidth)).toBeGreaterThan(0)
  const source = await generated.getAttribute('src')

  await row.getByRole('button', { name: 'Add Generated cover to favorites' }).click()
  const favorites = page.locator('section').filter({ has: page.getByRole('heading', { name: 'Favorites', exact: true }) })
  const favorite = favorites.locator('[data-slot="card"]').filter({ hasText: 'Generated cover' })
  await expect(favorite.locator('img')).toHaveAttribute('src', source!)
})
