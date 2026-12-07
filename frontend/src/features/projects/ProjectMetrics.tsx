import { useState } from 'react'
import { useTranslation } from 'react-i18next'
import type { ProjectSummary } from '@/api/models/project'
import { Popover, PopoverContent, PopoverTrigger } from '@/components/ui/popover'
import { RISK_DOT_CLASSES } from '@/features/items/riskClasses'

const stages = [
  { key: 'items', label: 'entityGroups.items', color: 'bg-foreground/55' },
  { key: 'assets', label: 'entityGroups.assets', color: 'bg-foreground/55' },
  { key: 'damages', label: 'ui:damage', color: 'bg-foreground/55' },
  { key: 'threats', label: 'ui:threats', color: 'bg-foreground/55' },
  { key: 'paths', label: 'entityGroups.attack-paths', color: 'bg-foreground/55' },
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

export function ProjectCoverageLegend() {
  const { t } = useTranslation()
  return (
    <div className="flex flex-wrap items-baseline gap-x-4 gap-y-2 px-2 text-sm text-muted-foreground">
      <span>{t('workspace.taraCoverage')}:</span>
      <ul aria-label={t('workspace.taraCoverage')} className="flex flex-wrap gap-x-4 gap-y-2">
        {stages.map(({ key, label, color }) => (
          <li key={key} className="flex items-center gap-1.5">
            <span aria-hidden="true" className={`size-2.5 shrink-0 rounded-sm ${color}`} />
            {t(label)}
          </li>
        ))}
      </ul>
    </div>
  )
}

export function ProjectMetrics({ summary }: { summary?: ProjectSummary }) {
  const { t } = useTranslation()
  const [details, setDetails] = useState<'hover' | 'pinned' | null>(null)
  const fractions = summary && coverage(summary)
  const gaps = fractions && stages.filter(({ key }) => !fractions[key][1] || fractions[key][0] < fractions[key][1])
  const caption = !gaps ? t('workspace.summaryUnavailable') : gaps.length
    ? t('workspace.gaps', { stages: [...gaps.slice(0, 2).map(({ label }) => t(label)), ...(gaps.length > 2 ? [`+${gaps.length - 2}`] : [])].join(', ') })
    : t('workspace.covered')
  return (
    <dl className="order-last grid w-full grid-cols-[2fr_1fr] gap-2 pl-1 text-xs lg:contents">
      <div>
        <dt className="wrap-anywhere lg:sr-only">{t('workspace.taraCoverage')}</dt>
        <dd onPointerLeave={() => setDetails(current => current === 'hover' ? null : current)}>
          <Popover open={details !== null} onOpenChange={open => setDetails(open ? 'pinned' : null)}>
            <PopoverTrigger asChild>
              <button type="button"
                onPointerEnter={event => { if (event.pointerType === 'mouse') setDetails(current => current ?? 'hover') }}
                onClick={event => { if (details === 'hover') { event.preventDefault(); setDetails('pinned') } }}
                aria-label={t('workspace.taraCoverage')}
                title={fractions ? undefined : t('workspace.summaryUnavailable')}
                className="relative z-10 grid h-5 w-[6.375rem] max-w-full cursor-pointer grid-cols-5 items-center gap-[3px] rounded-sm focus-visible:outline-2 focus-visible:outline-ring">
                {stages.map(({ key, color }) => {
                  const [covered, total] = fractions?.[key] ?? [0, 0]
                  return (
                    <span key={key} aria-hidden="true" className={`h-2 overflow-hidden rounded-[2px] ${fractions
                      ? 'bg-[color-mix(in_srgb,var(--background),var(--foreground)_12.5%)]'
                      : 'border border-dashed border-muted-foreground/35'}`}>
                      {covered > 0 && total > 0 && (
                        <span className={`block h-full ${color}`} style={{ width: `${100 * covered / total}%` }} />
                      )}
                    </span>
                  )
                })}
              </button>
            </PopoverTrigger>
            <PopoverContent className="w-72" align="start" sideOffset={0}
              onOpenAutoFocus={event => event.preventDefault()}
              onCloseAutoFocus={event => event.preventDefault()}>
              <strong>{t('workspace.taraCoverage')}</strong>
              {fractions ? (
                <dl className="space-y-2">
                  {stages.map(({ key, color }) => (
                    <div className="flex justify-between gap-2 text-xs" key={key}>
                      <dt><span className={`mr-2 inline-block size-2 rounded-sm ${color}`} />{t(`workspace.coverage.${key}`)}</dt>
                      <dd className="tabular-nums">{fractions[key].join('/')}</dd>
                    </div>
                  ))}
                </dl>
              ) : <p className="text-sm text-muted-foreground">{t('workspace.summaryUnavailable')}</p>}
            </PopoverContent>
          </Popover>
          <span className="block text-xs text-muted-foreground">{caption}</span>
        </dd>
      </div>
      <div>
        <dt className="wrap-anywhere lg:sr-only">{t('workspace.maxRisk')}</dt>
        <dd>{!summary ? '—' : summary.max_risk !== null ? (
          <span className={`inline-flex h-5 items-center rounded-md px-2 text-xs font-semibold whitespace-nowrap text-background ${RISK_DOT_CLASSES[summary.max_risk]}`}>
            {t('ui:riskValueLabel', { risk: summary.max_risk })}
          </span>
        ) :
          <span className="rounded-md bg-muted px-2 py-0.5 text-xs">{t('workspace.notRated')}</span>}</dd>
        {summary && summary.unrated > 0 && <dd className="mt-1 text-xs tabular-nums text-muted-foreground" title={t('workspace.unratedThreats')}>
          {t('workspace.unratedCount', { count: summary.unrated })}
        </dd>}
      </div>
    </dl>
  )
}
