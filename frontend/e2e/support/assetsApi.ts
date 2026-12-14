import type { Page } from '@playwright/test'

interface Asset {
  id: string
  item_definition_id: string
  display_id: string
  version: number
  name: string
  description?: string | null
  identification_source?: string | null
}

interface Property {
  id: string
  asset_id: string
  property_type: 'CONFIDENTIALITY' | 'INTEGRITY' | 'AVAILABILITY'
  description?: string | null
}

/** Leaves out empty fields, as the backend does. */
function withoutNulls<T extends object>(entry: T) {
  return Object.fromEntries(Object.entries(entry).filter(([, value]) => value !== null && value !== undefined))
}

const notFound = (what: string) => ({ status: 404, json: { status: 404, title: 'Not Found', detail: `${what} not found` } })

/**
 * Serves `/api/v1/item-definitions/{item_definition_id}/assets` and their `cybersecurity-properties` from memory,
 * since `vite preview` runs without the backend. Follows `backend/openapi.json`: list, create, get, update (PATCH,
 * null clears a field) and delete; deleting an asset deletes its properties.
 */
export async function stubAssetsApi(page: Page) {
  const assets = new Map<string, Asset>()
  const properties = new Map<string, Property>()
  // Numbered by the stub and never reused, as in the backend; the tests use one project per stub.
  let lastNumber = 0

  await page.route(/\/api\/v1\/item-definitions\/[^/]+\/assets(\/.*)?(\?.*)?$/, async (route) => {
    const request = route.request()
    const method = request.method()
    // /api/v1/item-definitions/{item}/assets/{asset}/cybersecurity-properties/{property}
    const [, , , , itemId, , assetId, sub, propertyId] = new URL(request.url()).pathname.split('/')

    if (!assetId) {
      if (method === 'GET') return route.fulfill({ json: [...assets.values()].filter((a) => a.item_definition_id === itemId).map(withoutNulls) })
      const asset: Asset = {
        ...(request.postDataJSON() as Pick<Asset, 'name' | 'description' | 'identification_source'>),
        id: crypto.randomUUID(),
        item_definition_id: itemId,
        display_id: `AS-${++lastNumber}`,
        version: 1,
      }
      assets.set(asset.id, asset)
      return route.fulfill({ status: 201, json: withoutNulls(asset) })
    }

    const asset = assets.get(assetId)
    if (!asset || asset.item_definition_id !== itemId) return route.fulfill(notFound('asset'))

    if (sub === 'cybersecurity-properties') {
      if (!propertyId) {
        if (method === 'GET') return route.fulfill({ json: [...properties.values()].filter((p) => p.asset_id === assetId).map(withoutNulls) })
        const property: Property = { ...(request.postDataJSON() as Omit<Property, 'id' | 'asset_id'>), id: crypto.randomUUID(), asset_id: assetId }
        properties.set(property.id, property)
        return route.fulfill({ status: 201, json: withoutNulls(property) })
      }
      const property = properties.get(propertyId)
      if (!property || property.asset_id !== assetId) return route.fulfill(notFound('cybersecurity property'))
      if (method === 'PATCH') Object.assign(property, request.postDataJSON())
      if (method === 'DELETE') {
        properties.delete(propertyId)
        return route.fulfill({ status: 204 })
      }
      return route.fulfill({ json: withoutNulls(property) })
    }

    if (method === 'PATCH') Object.assign(asset, request.postDataJSON(), { version: asset.version + 1 })
    if (method === 'DELETE') {
      assets.delete(assetId)
      for (const [id, property] of properties) if (property.asset_id === assetId) properties.delete(id)
      return route.fulfill({ status: 204 })
    }
    return route.fulfill({ json: withoutNulls(asset) })
  })
}
