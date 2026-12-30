import { useTranslation } from 'react-i18next'
import { NavLink, useSearchParams } from 'react-router-dom'

export interface PageTab {
  /** Path segment below the page URL, '' is the index tab. */
  path: string
  label: string
  /** Number shown in a circle after the label. */
  count?: number
}

/** Tabs of a workspace page as links to its child routes; they keep the query parameters. */
export function PageTabs({ label, tabs }: { label: string; tabs: PageTab[] }) {
  const { i18n } = useTranslation()
  const [searchParams] = useSearchParams()
  return (
    <nav aria-label={label} className="flex flex-wrap gap-4 border-b">
      {tabs.map((tab) => (
        <NavLink
          key={tab.path}
          to={{ pathname: tab.path, search: searchParams.toString() }}
          end
          className={({ isActive }) =>
            `-mb-px inline-flex items-center gap-1.5 border-b-2 pb-2 text-sm focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-ring ${isActive ? 'border-primary font-semibold text-primary' : 'border-transparent text-muted-foreground hover:text-foreground'}`
          }
        >
          {tab.label}{' '}
          {tab.count !== undefined && (
            <span className="inline-flex h-5 min-w-5 items-center justify-center rounded-full bg-muted px-1 text-xs tabular-nums">
              {tab.count.toLocaleString(i18n.resolvedLanguage)}
            </span>
          )}
        </NavLink>
      ))}
    </nav>
  )
}
