import createClient, { type Middleware } from 'openapi-fetch'
import type { paths } from './schema'

export interface ApiClientOptions {
  baseUrl?: string
  /** Returns the access token for a request, or null when signed out. */
  getToken?: () => string | null | undefined | Promise<string | null | undefined>
  /** Called on every 401 response with the access token the request sent, e.g. to renew it or sign out. */
  onUnauthorized?: (rejectedToken: string | null) => void
}

// The paths in `schema.d.ts` are complete (`/api/v1/me`, `/health/live`, `/auth/login`), because the
// backend mounts them that way and the proxy forwards the full URI. So the base URL is only the
// origin: empty for the same origin, `VITE_API_BASE_URL` for a backend elsewhere.
export function createApiClient({
  baseUrl = import.meta.env.VITE_API_BASE_URL ?? '',
  getToken,
  onUnauthorized,
}: ApiClientOptions = {}) {
  const client = createClient<paths>({ baseUrl })

  const middleware: Middleware = {
    async onRequest({ request }) {
      const token = await getToken?.()
      if (token) request.headers.set('Authorization', `Bearer ${token}`)
      return request
    },
    onResponse({ request, response }) {
      if (response.status === 401) {
        onUnauthorized?.(request.headers.get('Authorization')?.replace(/^Bearer /, '') ?? null)
      }
    },
  }
  client.use(middleware)

  return client
}

export type ApiClient = ReturnType<typeof createApiClient>
