import type { Project } from '@/api/models/project'

export type SortKey = 'date' | 'name' | 'risk'
export type ProjectSort = { key: SortKey; descending: boolean }

/** First direction of a field: names from A, dates from the newest, risks from the highest. */
export const sortBy = (key: SortKey): ProjectSort => ({ key, descending: key !== 'name' })

export function sortProjects(projects: Project[], { key, descending }: ProjectSort, language: string) {
  const direction = descending ? -1 : 1
  return projects.toSorted((a, b) => {
    if (key === 'name') return direction * a.name.localeCompare(b.name, language)
    const newest = b.updatedAt.localeCompare(a.updatedAt)
    if (key === 'date') return descending ? newest : -newest
    const [riskA, riskB] = [a.summary?.max_risk ?? null, b.summary?.max_risk ?? null]
    // Projects without a rating have nothing to compare, so they stay last in both directions.
    if (riskA === null || riskB === null) return Number(riskA === null) - Number(riskB === null) || newest
    return direction * (riskA - riskB) || newest
  })
}
