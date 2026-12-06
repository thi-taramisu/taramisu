import { ApiError } from './errors'
import type { ItemDefinition } from './models/item'

const key = (projectId: string, id: string) => `${projectId}/${id}`

/**
 * The owning item of elements on item-scoped routes (`/item-definitions/{item_definition_id}/...`), whose page URL
 * has only the element ID. Listing an item's elements remembers their item; an element that was not listed before is
 * looked up in the items of its project, so it is only found in the project it belongs to.
 *
 * @param listItems the items of a project
 * @param listElements lists the elements of an item and calls `remember` for each of them
 */
export function createOwnerLookup(
  listItems: (projectId: string) => Promise<ItemDefinition[]>,
  listElements: (projectId: string, itemId: string) => Promise<unknown>,
  notFound: string,
) {
  const owners = new Map<string, string>()
  // Lookups in progress, so the queries of one page share one walk through the items.
  const lookups = new Map<string, Promise<string>>()

  async function find(projectId: string, id: string) {
    for (const item of await listItems(projectId)) {
      await listElements(projectId, item.id)
      const found = owners.get(key(projectId, id))
      if (found) return found
    }
    throw new ApiError(404, notFound)
  }

  return {
    remember: (projectId: string, id: string, itemId: string) => void owners.set(key(projectId, id), itemId),
    forget: (projectId: string, id: string) => void owners.delete(key(projectId, id)),
    itemOf: async (projectId: string, id: string) => {
      const known = owners.get(key(projectId, id))
      if (known) return known
      const running = lookups.get(key(projectId, id))
      if (running) return running
      const lookup = find(projectId, id).finally(() => lookups.delete(key(projectId, id)))
      lookups.set(key(projectId, id), lookup)
      return lookup
    },
  }
}
