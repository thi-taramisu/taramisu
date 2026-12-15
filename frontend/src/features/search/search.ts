import type { SearchResult, SearchType } from '../../api/models/search'
import { ENTITY_TYPES, entityPath } from '../workspace/entities'

export const SEARCH_TYPES: SearchType[] = ['projects', ...Object.keys(ENTITY_TYPES) as SearchType[]]
export const searchResultKey = (result: SearchResult) => `${result.project.id}/${result.type}/${result.id}`
export function searchResultPath(result: SearchResult) {
  if (result.type === 'projects') return `/projects/${result.project.id}`
  const path = entityPath(result.project.id, result.type, result.id)
  return result.type === 'damage-scenarios' && result.item
    ? `${path}?${new URLSearchParams({ itemId: result.item.id })}`
    : path
}
