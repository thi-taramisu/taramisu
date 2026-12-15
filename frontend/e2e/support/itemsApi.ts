import type { Page } from '@playwright/test'
import type { components } from '../../src/api/schema.js'

type ItemBody = components['schemas']['ItemDefinitionBody']
type ItemDefinition = components['schemas']['ItemDefinition']

/** Leaves out empty fields, as the backend does. */
function withoutNulls(item: ItemDefinition) {
  return Object.fromEntries(Object.entries(item).filter(([, value]) => value !== null && value !== undefined))
}

/**
 * Serves `/api/v1/projects/{project_id}/item-definitions` from memory, since `vite preview` runs without the
 * backend. Follows `backend/openapi.json`: list, create, get, update (PATCH, null clears a field) and delete.
 */
export async function stubItemsApi(page: Page) {
  await page.route(/\/api\/v1\/item-definitions\/[^/]+\/(damage-scenarios|damage-scenario-asset-properties|threat-damage-links|threat-attack-path-links|assets)(\?.*)?$/, (route) => route.fulfill({ json: [] }))
  const items = new Map<string, ItemDefinition>()
  // Numbered per project and never reused, as in the backend.
  const lastNumber = new Map<string, number>()
  const notFound = { status: 404, json: { status: 404, title: 'Not Found', detail: 'item definition not found' } }

  // The workspace also asks for the attack paths of its real items.
  await page.route(/\/api\/v1\/item-definitions\/[^/]+\/attack-paths(\?.*)?$/, async (route) => {
    const itemId = new URL(route.request().url()).pathname.split('/')[4]!
    return route.fulfill(items.has(itemId) ? { json: [] } : notFound)
  })

  await page.route(/\/api\/v1\/projects\/[^/]+\/item-definitions(\/[^/?]+)?(\?.*)?$/, async (route) => {
    const request = route.request()
    const [, , , , projectId, , itemId] = new URL(request.url()).pathname.split('/')
    if (!itemId) {
      if (request.method() === 'GET') {
        return route.fulfill({ json: [...items.values()].filter((item) => item.tara_project_id === projectId).map(withoutNulls) })
      }
      const number = (lastNumber.get(projectId) ?? 0) + 1
      lastNumber.set(projectId, number)
      const item: ItemDefinition = {
        ...(request.postDataJSON() as ItemBody),
        id: crypto.randomUUID(),
        tara_project_id: projectId,
        display_id: `IT-${number}`,
        version: 1,
        created_at: new Date().toISOString(),
      }
      items.set(item.id, item)
      return route.fulfill({ status: 201, json: withoutNulls(item) })
    }
    const item = items.get(itemId)
    if (!item || item.tara_project_id !== projectId) return route.fulfill(notFound)
    if (request.method() === 'PATCH') Object.assign(item, request.postDataJSON(), { version: item.version + 1 })
    if (request.method() === 'DELETE') {
      items.delete(itemId)
      return route.fulfill({ status: 204 })
    }
    return route.fulfill({ json: withoutNulls(item) })
  })
}
