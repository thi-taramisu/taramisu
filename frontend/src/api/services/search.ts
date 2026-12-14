import type { SearchPage, SearchProject, SearchRequest } from '../models/search'

/** Search and filter choices share the current user's accessible project directory. */
export interface SearchService {
  listProjects(signal: AbortSignal): Promise<SearchProject[]>
  search(request: SearchRequest, options: { signal: AbortSignal }): Promise<SearchPage>
}
