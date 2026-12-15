import { ArrowDown, ArrowUp } from 'lucide-react'
import { useTranslation } from 'react-i18next'
import { sortBy, type ProjectSort, type SortKey } from './sortProjects'

/** Column heading that sorts the list; another click on the same heading turns the order around. */
export function SortHeading({ field, label, sort, onSort, className = '' }: {
  field: SortKey
  label: string
  sort: ProjectSort
  onSort: (sort: ProjectSort) => void
  className?: string
}) {
  const { t } = useTranslation()
  const active = sort.key === field
  const Arrow = sort.descending ? ArrowDown : ArrowUp
  return (
    <button
      type="button"
      className={`flex w-fit items-center gap-1 rounded-sm hover:text-foreground focus-visible:outline-2 focus-visible:outline-ring ${active ? 'text-foreground' : ''} ${className}`}
      onClick={() => onSort(active ? { key: field, descending: !sort.descending } : sortBy(field))}
    >
      {label}{' '}
      {active && <>
        <Arrow aria-hidden="true" size={13} />
        <span className="sr-only">{t(sort.descending ? 'workspace.sortedDescending' : 'workspace.sortedAscending')}</span>
      </>}
    </button>
  )
}
