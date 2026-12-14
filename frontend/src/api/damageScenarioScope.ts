import type { ApiClient } from './client'
import { ApiError } from './errors'
import type { ItemService } from './services/items'
import { unwrap } from './unwrap'
import { readAllPages, type PageRequest } from './pagination'

export const scenarioCollection = '/api/v1/item-definitions/{item_definition_id}/damage-scenarios'
export const itemParams = (itemId: string) => ({ params: { path: { item_definition_id: itemId } } })
export const pageParams = (itemId: string, query: PageRequest) => ({ params: { path: { item_definition_id: itemId }, query } })
// Example records may omit backend metadata; real writes require the original version.
export type RecordMetadata = { version?: number; display_id?: string }
export const metadata = (row: object): RecordMetadata => row as RecordMetadata

/** Never obtain a fresh version to replace the version a form was loaded with. */
export function requireVersion(version: number | undefined): Record<string, string> {
  if (version === undefined || !Number.isInteger(version) || version < 0) throw new ApiError(428, 'Reload the record before changing it: its original version is required.')
  return { 'If-Match': `"${version}"` }
}

const key = (projectId: string, id: string) => `${projectId}:${id}`

/** Cache only ownership identifiers, not editable records or permissions. Every data request still reaches the backend. */
export function createScenarioScope(client: ApiClient, items: ItemService) {
  const owners = new Map<string, string>()
  const locating = new Map<string, Promise<string>>()
  const checkedItems = new Set<string>()
  const remember = (projectId: string, id: string, itemId: string) => { owners.set(key(projectId, id), itemId) }
  async function checkItem(projectId: string, itemId: string) {
    if (!checkedItems.has(key(projectId, itemId))) {
      await items.get(projectId, itemId)
      checkedItems.add(key(projectId, itemId))
    }
  }
  async function list(projectId: string, itemId: string) {
    await checkItem(projectId, itemId)
    const rows = await readAllPages((query) => unwrap(client.GET(scenarioCollection, pageParams(itemId, query))).then((page) => page ?? []))
    for (const row of rows) remember(projectId, row.id, itemId)
    return rows
  }
  async function resolve(projectId: string, id: string, hint?: string): Promise<string> {
    if (hint) { await checkItem(projectId, hint); return hint }
    const cached = owners.get(key(projectId, id))
    if (cached) return cached
    const existing = locating.get(key(projectId, id))
    if (existing) return existing
    const pending = (async () => {
      for (const item of await items.list(projectId)) {
        checkedItems.add(key(projectId, item.id))
        if ((await list(projectId, item.id)).some((row) => row.id === id)) return item.id
      }
      throw new ApiError(404, 'Damage scenario not found.')
    })()
    locating.set(key(projectId, id), pending)
    try { return await pending } finally { locating.delete(key(projectId, id)) }
  }
  return { list, resolve, remember, checkItem }
}
