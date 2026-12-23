import { GraphSkeleton } from '@/components/loading/GraphSkeleton'
import { useTranslation } from 'react-i18next'
import { useState } from 'react'
import { Link, useParams, useSearchParams } from 'react-router-dom'
import { MarkerType, type Edge, type XYPosition } from '@xyflow/react'
import { ArrowRight, RotateCcw, X } from 'lucide-react'
import { Button } from '@/components/ui/button'
import { Label } from '@/components/ui/label'
import { Switch } from '@/components/ui/switch'
import { ENTITY_ICONS } from '@/lib/entityIcons'
import type { ThreatScenarioRisks } from '../../api/models/threatScenario'
import { useThreatScenariosRisks } from '../../api/queries/items'
import type { TreeNode } from '../../api/models/tree'
import { entityTitle, findNodePaths, formatEntityId, selectedHierarchyPath } from '../workspace/entities'
import { elementKey, graphNeighborhood, type GraphElement } from './graphModel'
import type { RelationNode } from './GraphNode'
import { GraphCanvas } from './GraphCanvas'
import { riskClasses, riskStroke, riskText } from './riskStyles'
import { graphRiskThreats, withGraphRisks } from './graphRisks'
import { useRelationGraph } from './useRelationGraph'
import { graphDestination, graphSourcePath } from './graphDestination'
import '@xyflow/react/dist/style.css'

/** Relation graph: the query string carries focus and display mode through tree navigation. */
export function RelationGraphView({ type, tree = [] }: { type: GraphElement['type']; tree?: TreeNode[] }) {
  const { t } = useTranslation()
  const { projectId = '', entityId = '' } = useParams()
  const [params, setParams] = useSearchParams()
  const minimal = params.get('graphMode') === 'minimal'
  const focus = elementKey(type, entityId)
  const [selected, setSelected] = useState<{ focus: string; key: string } | null>(null)
  const [resetVersion, setResetVersion] = useState(0)
  const layoutKey = `${projectId}:${focus}`
  const [layouts, setLayouts] = useState<Record<string, Record<string, XYPosition>>>({})
  const graph = useRelationGraph(projectId)
  const threatIds = graph.data ? graphRiskThreats(graph.data, graphNeighborhood(graph.data, focus)) : []
  const risks = useThreatScenariosRisks(projectId, threatIds)
  const riskPending = risks.some((query) => query.isPending)
  const riskFailed = risks.some((query) => query.isError)
  const currentPath = selectedHierarchyPath(findNodePaths(type, entityId, tree), params.toString()) ?? []

  if (!graph.data) {
    if (graph.isError) return (
      <div role="alert" className="grid justify-items-start gap-3 rounded-lg border p-6">
        <p>{t('ui:theGraphCouldNotBeLoadedRelationsMayBeIncomplete')}</p>
        <Button variant="outline" onClick={() => void graph.refetch()}>{t('ui:retry')}</Button>
      </div>
    )
    return <GraphSkeleton label={t('ui:loadingGraph')} />
  }
  const responses = new Map<string, ThreatScenarioRisks>()
  threatIds.forEach((id, index) => {
    const data = risks[index]?.data
    if (data) responses.set(id, data)
  })
  const ratedGraph = withGraphRisks(graph.data, responses)
  const visible = graphNeighborhood(ratedGraph, focus)
  const unknownRiskText = riskFailed ? t('ui:graphRatingsUnavailable') : riskPending ? t('ui:loadingRisks') : undefined
  const ratingText = (risk: number | null) => risk === null && unknownRiskText ? unknownRiskText : riskText(t, risk)
  const active = visible.elements.find((element) => element.key === focus)
  if (!active) return <p className="rounded-lg border border-dashed p-6 text-muted-foreground">{t('ui:noGraphDataForThisElement')}</p>

  const connected = visible.elements.filter((element) => element.key !== focus)
  // Match the threat-centered wireframe; other elements keep parents left and consequences right.
  const left = connected.filter((element) => type === 'threat-scenarios'
    ? element.type === 'attack-paths'
    : visible.relations.some((edge) => edge.source === element.key && edge.target === focus))
  const top = connected.filter((element) => type === 'threat-scenarios' && element.type === 'assets')
  const right = connected.filter((element) => !left.includes(element) && !top.includes(element))
  const rows = Math.max(left.length, right.length, 1)
  const centerY = 150 + (rows - 1) * 75
  const positions = new Map([[focus, { x: 380, y: centerY }]])
  for (const [column, x] of [[left, 40], [right, 720]] as const) {
    column.forEach((element, i) => positions.set(element.key, { x, y: centerY + (i - (column.length - 1) / 2) * 150 }))
  }
  top.forEach((element, i) => positions.set(element.key, { x: 380 + i * 270, y: 0 }))
  // Ports belong to the initial semantic layout. Dragging changes coordinates, never connection sides.
  const portPositions = new Map(positions)
  for (const element of visible.elements) {
    const moved = layouts[layoutKey]?.[element.key]
    if (moved) positions.set(element.key, moved)
  }
  const nodes: RelationNode[] = visible.elements.map((element) => ({
    id: element.key,
    type: 'relation',
    position: positions.get(element.key)!,
    data: { element, href: destination(element, true), graphHref: destination(element), minimal, ratingLabel: ratingText(element.risk), active: element.key === focus, inspect: (key) => setSelected({ focus, key }) },
  }))
  const edges: Edge[] = visible.relations.map((relation) => {
    const start = portPositions.get(relation.source)!
    const end = portPositions.get(relation.target)!
    const vertical = start.x === end.x
    const color = riskStroke(relation.risk)
    return {
      ...relation,
      sourceHandle: vertical ? (start.y < end.y ? 'bottom' : 'top') : (start.x < end.x ? 'right' : 'left'),
      targetHandle: vertical ? (start.y < end.y ? 'top' : 'bottom') : (start.x < end.x ? 'left' : 'right'),
      type: 'smoothstep',
      label: ratingText(relation.risk),
      style: { stroke: color, strokeWidth: 2, strokeDasharray: relation.risk === null ? '5 5' : undefined },
      labelStyle: { fill: 'var(--foreground)', fontSize: 10 },
      labelBgStyle: { fill: 'var(--background)' },
      markerEnd: { type: MarkerType.ArrowClosed, color },
    }
  })
  const inspected = selected?.focus === focus ? visible.elements.find((element) => element.key === selected.key) : undefined
  const InspectedIcon = ENTITY_ICONS[inspected?.type ?? type]
  const related = inspected ? graph.data.elements.filter((element) => graph.data.relations.some((relation) =>
    (relation.source === inspected.key && relation.target === element.key) || (relation.target === inspected.key && relation.source === element.key),
  )) : []
  const inspectedPath = inspected ? graphSourcePath(inspected, tree, currentPath) : currentPath

  function destination(element: GraphElement, editing = false, source: readonly TreeNode[] = currentPath) {
    return graphDestination(projectId, element, params, tree, source, editing)
  }

  return (
    <section aria-label={t('ui:relationGraph')} className="flex min-h-[600px] flex-1 flex-col overflow-hidden rounded-xl border bg-background">
      <div className="flex flex-wrap items-center justify-between gap-3 border-b px-4 py-3">
        <div className="flex items-center gap-3">
          <div className="min-w-0">
            <h2 className="wrap-anywhere text-sm font-semibold">{entityTitle(active)}</h2>
            <p className="text-xs text-muted-foreground">{t(`entities.${active.type}`)} · {t('ui:graphFocusScope')}</p>
          </div>
          <span className={`rounded-full border px-2 py-0.5 text-xs ${riskClasses[active.risk ?? 0] ?? 'text-muted-foreground'}`}>
            {ratingText(active.risk)}{active.risk !== null && t('ui:highestRelated')}
          </span>
        </div>
        <div className="flex items-center gap-3">
          <Switch id="graph-minimal" checked={minimal} onCheckedChange={(checked) => {
            const next = new URLSearchParams(params)
            if (checked) next.set('graphMode', 'minimal')
            else next.delete('graphMode')
            setParams(next, { replace: true })
          }} />
          <Label htmlFor="graph-minimal">{t('ui:minimalView')}</Label>
          <Button variant="ghost" size="sm" aria-label={t('ui:resetGraphLayout')} onClick={() => {
            setLayouts((previous) => ({ ...previous, [layoutKey]: {} }))
            setResetVersion((value) => value + 1)
          }}><RotateCcw aria-hidden="true" />{t('ui:resetLayout')}</Button>
        </div>
      </div>
      {riskFailed && (
        <div className="flex flex-wrap items-center gap-2 border-b px-4 py-2">
          <p role="alert" className="text-sm text-destructive">{t('ui:graphRatingsLoadError')}</p>
          <Button size="sm" variant="outline" onClick={() => {
            for (const query of risks) if (query.isError) void query.refetch()
          }}>{t('ui:retry')}</Button>
        </div>
      )}
      <div className="relative min-h-[480px] flex-1" style={{ height: 'min(65vh, 720px)' }}>
        <GraphCanvas
          key={`${focus}:${resetVersion}`}
          nodes={nodes}
          edges={edges}
          onMove={(id, position) => setLayouts((previous) => ({
            ...previous,
            [layoutKey]: { ...previous[layoutKey], [id]: position },
          }))}
          onClearSelection={() => setSelected(null)}
        />
        {inspected && (
          <aside aria-label={t('ui:selectedGraphElement')} className="absolute top-3 right-3 z-10 w-72 max-w-[calc(100%-1.5rem)] rounded-xl border bg-popover p-4 text-popover-foreground shadow-xl">
            <div className="flex items-start justify-between gap-2">
              <div className="flex min-w-0 items-start gap-2">
                <InspectedIcon aria-hidden="true" className="mt-0.5 size-4 shrink-0 text-muted-foreground" />
                <div className="min-w-0 wrap-anywhere">
                  <p className="text-[10px] font-medium uppercase tracking-wider text-muted-foreground">{t(`entities.${inspected.type}`)} · {formatEntityId(inspected.code)}</p>
                  <h2 className="mt-1 text-sm font-semibold">{inspected.name}</h2>
                </div>
              </div>
              <Button variant="ghost" size="icon-xs" aria-label={t('ui:closeElementDetails')} onClick={() => setSelected(null)}><X aria-hidden="true" /></Button>
            </div>
            <p className="mt-2 text-xs text-muted-foreground">{ratingText(inspected.risk)}{inspected.risk !== null && t('ui:highestRelatedRisk')}</p>
            <div className="mt-4 flex gap-2">
              <Button variant="outline" size="sm" asChild><Link to={destination(inspected, true)}>{t('ui:edit')}</Link></Button>
              <Button size="sm" asChild><Link to={destination(inspected)}>{t('ui:jumpTo')} <ArrowRight aria-hidden="true" /></Link></Button>
            </div>
            <p className="mt-4 text-[10px] font-medium uppercase tracking-wider text-muted-foreground">{t('ui:relatedTo')}</p>
            <div className="mt-2 flex flex-wrap gap-1.5">
              {related.map((element) => {
                const Icon = ENTITY_ICONS[element.type]
                return (
                  <Link key={element.key} to={destination(element, false, inspectedPath)} className="inline-flex max-w-full items-center gap-1.5 rounded-full border bg-muted px-2 py-1 text-xs hover:bg-accent focus-visible:outline-2 focus-visible:outline-ring" title={element.name}>
                    <Icon aria-hidden="true" className="size-3 shrink-0" />
                    <span className="min-w-0 truncate">{entityTitle(element)}</span>
                  </Link>
                )
              })}
              {related.length === 0 && <span className="text-xs text-muted-foreground">{t('ui:noLinkedElementsText')}</span>}
            </div>
          </aside>
        )}
      </div>
      <div className="flex flex-wrap items-center gap-x-4 gap-y-2 border-t px-4 py-3 text-[11px] text-muted-foreground">
        <span>{t('ui:graphNavigationHint')}</span>
        {[1, 2, 3, 4, 5].map((risk) => <span key={risk} className="flex items-center gap-1"><span className={`size-2.5 rounded-full border ${riskClasses[risk]}`} />{t('ui:risk')} {risk}</span>)}
        <span>{unknownRiskText ?? t('ui:dashedNotRated')}</span>
      </div>
    </section>
  )
}
