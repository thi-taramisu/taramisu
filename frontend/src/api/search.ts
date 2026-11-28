import type { ApiClient } from './client'
import { ApiError } from './errors'
import type { SearchService } from './services/search'

export function createSearchApi(client: ApiClient): SearchService {
  return {
    async listProjects(signal) {
      const { data, response } = await client.GET('/api/v1/projects', { signal })
      if (!response.ok) throw new ApiError(response.status, response.statusText)
      return (data ?? []).map(({ id, name }) => ({ id, name }))
    },
    async search({ query, projectIds, types, offset }, { signal }) {
      const q = query.trim()
      // Example workspace routes use slugs. They cannot match a backend project UUID.
      const ids = projectIds.filter((id) => /^[0-9a-f]{8}(?:-[0-9a-f]{4}){3}-[0-9a-f]{12}$/i.test(id))
      if (!q || (projectIds.length > 0 && ids.length === 0)) return { results: [], total: 0, nextOffset: null }

      const { data, response } = await client.GET('/api/v1/search', {
        params: { query: { q, project_id: ids, type: types, offset } },
        signal,
      })
      if (!data) throw new ApiError(response.status, response.statusText)

      return {
        results: data.results.map(({ display_id, ...result }) => ({ ...result, code: display_id ?? undefined })),
        total: data.total,
        nextOffset: data.next_offset,
      }
    },
  }
}
