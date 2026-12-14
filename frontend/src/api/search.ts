import type { ApiClient } from './client'
import { ApiError } from './errors'
import type { SearchService } from './services/search'

export function createSearchApi(client: ApiClient): SearchService {
  return {
    source: 'backend',
    async listProjects(signal) {
      const { data, response } = await client.GET('/api/v1/projects', { signal })
      if (!response.ok) throw new ApiError(response.status, response.statusText)
      return (data ?? []).map(({ id, name }) => ({ id, name }))
    },
    async search({ query, projectIds, types, offset }, { signal }) {
      const q = query.trim()
      if (!q) return { results: [], total: 0, nextOffset: null }

      const { data, response } = await client.GET('/api/v1/search', {
        params: { query: { q, project_id: projectIds, type: types, offset } },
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
