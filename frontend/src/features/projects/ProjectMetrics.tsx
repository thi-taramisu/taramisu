import { useState } from 'react'
import { useTranslation } from 'react-i18next'
import type { ProjectSummary } from '@/api/models/project'
import { Popover, PopoverContent, PopoverTrigger } from '@/components/ui/popover'
import { RiskBadge } from '@/features/items/RiskBadge'

const stages = [
  { key: 'items', label: 'entityGroups.items', color: 'text-primary/95' },
  { key: 'assets', label: 'entityGroups.assets', color: 'text-primary/84' },
  { key: 'damages', label: 'ui:damage', color: 'text-primary/73' },
  { key: 'threats', label: 'ui:threats', color: 'text-primary/62' },
  { key: 'paths', label: 'entityGroups.attack-paths', color: 'text-primary/51' },
] as const

function coverage(s: ProjectSummary) {
  return {
    items: [Number(s.items > 0), 1],
    assets: [s.items_with_assets, s.items],
    damages: [s.assets_with_damage, s.assets],
    threats: [s.damages_with_threats, s.damages],
    paths: [s.threats_with_paths, s.threats],
  } as const
}

export function ProjectCoverageLegend({ fractions }: { fractions?: ReturnType<typeof coverage> }) {
  const { t } = useTranslation()
  return (
    <div className="space-y-2 text-sm">
      <strong>{t('workspace.taraCoverage')}</strong>
      <ul aria-label={t('workspace.taraCoverage')} className="grid gap-2 text-xs">
        {stages.map(({ key, label, color }) => (
          <li key={key} className="flex items-center gap-1.5">
            <span aria-hidden="true" className={`size-2 shrink-0 rounded-sm bg-current ${color}`} />
            <span>{fractions ? t(`workspace.coverage.${key}`) : t(label)}</span>
            {fractions && <span className="ml-auto tabular-nums">{fractions[key].join('/')}</span>}
          </li>
        ))}
      </ul>
    </div>
  )
}

/** Coverage and highest risk of a project: table cells in the list, a labelled pair in a card. */
export function ProjectMetrics({ summary, card = false }: { summary?: ProjectSummary; card?: boolean }) {
  const { t } = useTranslation()
  const [details, setDetails] = useState<'hover' | 'pinned' | null>(null)
  const fractions = summary && coverage(summary)

  function coverageCaption() {
    if (!fractions) return t('workspace.summaryUnavailable')
    const gaps = stages.filter(({ key }) => {
      const [covered, total] = fractions[key]
      return total === 0 || covered < total
    })
    if (!gaps.length) return t('workspace.covered')
    const names = gaps.slice(0, 2).map(({ label }) => t(label))
    if (gaps.length > 2) names.push(`+${gaps.length - 2}`)
    return t('workspace.gaps', { stages: names.join(', ') })
  }

  const label = `mb-1 font-medium text-muted-foreground ${card ? '' : '@2xl:sr-only'}`
  return (
    <dl className={`grid grid-cols-[minmax(0,1fr)_auto] gap-4 text-xs ${card ? '' : 'order-last w-full pl-1 @2xl:contents'}`}>
      <div>
        <dt className={label}>{t('workspace.taraCoverage')}</dt>
        <dd onPointerLeave={() => setDetails(current => current === 'hover' ? null : current)}>
          <Popover open={details !== null} onOpenChange={open => setDetails(open ? 'pinned' : null)}>
            <PopoverTrigger asChild>
              <button type="button"
                onPointerEnter={event => { if (event.pointerType === 'mouse') setDetails(current => current ?? 'hover') }}
                onClick={event => { if (details === 'hover') { event.preventDefault(); setDetails('pinned') } }}
                aria-label={t('workspace.taraCoverage')}
                title={fractions ? undefined : t('workspace.summaryUnavailable')}
                className="relative z-10 grid h-5 w-36 max-w-full cursor-pointer grid-cols-5 items-center gap-[3px] rounded-sm focus-visible:outline-2 focus-visible:outline-ring">
                {stages.map(({ key, color }) => {
                  const [covered, total] = fractions?.[key] ?? [0, 0]
                  return (
                    <span key={key} aria-hidden="true" className={`h-2 overflow-hidden rounded-[2px] ${color} ${fractions
                      ? 'bg-primary/10'
                      : 'border border-dashed border-muted-foreground/35'}`}>
                      {covered > 0 && total > 0 && (
                        <span className="block h-full bg-current" style={{ width: `${100 * covered / total}%` }} />
                      )}
                    </span>
                  )
                })}
              </button>
            </PopoverTrigger>
            <PopoverContent className="w-72" align="start" sideOffset={0}
              onOpenAutoFocus={event => event.preventDefault()}
              onCloseAutoFocus={event => event.preventDefault()}>
              {fractions
                ? <ProjectCoverageLegend fractions={fractions} />
                : <p className="text-sm text-muted-foreground">{t('workspace.summaryUnavailable')}</p>}
            </PopoverContent>
          </Popover>
          <span className="block text-xs leading-5 text-muted-foreground">{coverageCaption()}</span>
        </dd>
      </div>
      <div>
        <dt className={label}>{t('workspace.maxRisk')}</dt>
        <dd>
          {!summary ? '—' : summary.max_risk === null
            ? <span className="text-muted-foreground">{t('workspace.notRated')}</span>
            : <RiskBadge value={summary.max_risk} />}
        </dd>
        {summary && summary.unrated > 0 && <dd className="mt-0.5 text-xs tabular-nums text-muted-foreground" title={t('workspace.unratedThreats')}>
          {t('workspace.unratedCount', { count: summary.unrated })}
        </dd>}
      </div>
    </dl>
  )
}
