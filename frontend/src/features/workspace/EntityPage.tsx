import { GraphSkeleton } from '@/components/loading/GraphSkeleton'
import { useTranslation } from 'react-i18next'
import { lazy, Suspense, useState, type ReactNode } from 'react'
import { NavLink, Outlet, useParams, useSearchParams } from 'react-router-dom'
import { useProjectTree } from '../../api/queries/items'
import type { EntityType } from '../../api/models/tree'
import { ENTITY_TYPES, isUnassignedIn, findNodePaths, selectedHierarchyPath, formatEntityId } from './entities'
import { EntityBreadcrumbs } from './EntityBreadcrumbs'
import { isLinkable, PARENT_TYPES } from './treeDragDrop'
import { UnassignedNotice } from './UnassignedNotice'
import { ViewSwitch } from './ViewSwitch'

const RelationGraphView = lazy(() => import('../graph/RelationGraphView').then((module) => ({ default: module.RelationGraphView })))

interface EntityPageProps {
  type: EntityType
  /** Heading; defaults to the name of the element in the project tree. */
  name?: string
  /** Display ID such as DS-1, shown next to the type; defaults to the code in the project tree. */
  code?: string
  /** Buttons on the right of the header, e.g. delete. */
  actions?: ReactNode
  /** Numbers shown in a circle after the tab label, by tab path. */
  tabCounts?: Record<string, number>
}

/**
 * Page of one element (item, asset, ...) with its tabs as child routes.
 * With `?view=graph` it shows the relation graph instead (Graph Concept wireframes).
 */
export function EntityPage({ type, name, code, actions, tabCounts = {} }: EntityPageProps) {
  const { t, i18n } = useTranslation()
  const { projectId = '', entityId = '' } = useParams()
  const [searchParams] = useSearchParams()
  const { data: tree, isPending } = useProjectTree(projectId)
  const { tabs } = ENTITY_TYPES[type]
  const [saveControls, setSaveControls] = useState<HTMLDivElement | null>(null)
  const label = t(`entities.${type}`)
  const paths = tree ? findNodePaths(type, entityId, tree) : []
  const path = selectedHierarchyPath(paths, `?${searchParams}`)
  const item = path?.[0]
  const node = path?.at(-1)
  // `||`, not `??`: an empty code from the API (not assigned yet) falls back to the tree node's code.
  const displayCode = code || node?.code
  const typeAndId = displayCode ? `${label} ${formatEntityId(displayCode)}` : label

  return (
    <div className="flex h-full flex-col gap-4">
      <EntityBreadcrumbs projectId={projectId} paths={paths} path={path ?? [{
        type, id: entityId, name: isPending ? t('ui:loading') : t('ui:pathUnavailable'),
      }]} />
      <div className="flex flex-wrap items-start gap-x-4 gap-y-2">
        <div className="min-w-40 flex-1">
          <p className="text-xs uppercase tabular-nums text-muted-foreground">{typeAndId}</p>
          <h1 className="text-xl font-semibold">
            {name ?? node?.name ?? entityId}
            {/* Keeps the ID in the heading's accessible name for heading navigation; the line above shows it visually. */}
            {displayCode && <span className="sr-only">, {typeAndId}</span>}
          </h1>
        </div>
        <div className="flex flex-wrap items-center gap-2">
          <ViewSwitch />
          {actions}
          <div ref={setSaveControls} className="empty:hidden" />
        </div>
      </div>
      {item && isLinkable(type) && isUnassignedIn(item, type, entityId) && (
        <UnassignedNotice parent={PARENT_TYPES[type]} projectId={projectId} itemId={item.id} />
      )}
      {searchParams.get('view') === 'graph' ? (
        <Suspense fallback={<GraphSkeleton label={t('ui:loadingGraph')} />}><RelationGraphView type={type} tree={tree} /></Suspense>
      ) : (
        <>
          <nav aria-label={t('navigation.entityTabs', { type: label })} className="flex flex-wrap gap-4 border-b">
            {tabs.map((tab) => (
              <NavLink
                key={tab.path}
                to={{ pathname: tab.path, search: searchParams.toString() }}
                end
                className={({ isActive }) =>
                  `-mb-px inline-flex items-center gap-1.5 border-b-2 pb-2 text-sm focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-ring ${isActive ? 'border-primary font-semibold text-primary' : 'border-transparent text-muted-foreground hover:text-foreground'}`
                }
              >
                {t(`navigation.tabs.${tab.path || 'definition'}`)}{' '}
                {tabCounts[tab.path] !== undefined && (
                  <span className="inline-flex h-5 min-w-5 items-center justify-center rounded-full bg-muted px-1 text-xs tabular-nums">
                    {tabCounts[tab.path].toLocaleString(i18n.resolvedLanguage)}
                  </span>
                )}
              </NavLink>
            ))}
          </nav>
          <div className="min-h-0 flex-1">
            <Outlet context={saveControls} />
          </div>
        </>
      )}
    </div>
  )
}
