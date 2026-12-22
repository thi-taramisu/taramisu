import { useTranslation } from 'react-i18next'
import { Button } from '@/components/ui/button'
import { cn } from '@/lib/utils'
import { RISK_MATRIX } from '../../api/riskMatrix'
import { FEASIBILITY } from '../attack-paths/attackFeasibility'
import { impactLabel } from '../damage-scenarios/impactScale'
import { RISK_CLASSES, RISK_DOT_CLASSES } from '../items/riskClasses'
import { MatrixGrid } from '../threat-scenarios/RiskMatrix'
import { isSameFilter, matchesFilter, type RatedThreat, type RiskFilter } from './riskOverview'

interface RiskSummaryProps {
  /** The counted threat scenarios; only those with an open treatment while `openOnly` is set. */
  threats: RatedThreat[]
  filter: RiskFilter | null
  onFilter: (filter: RiskFilter | null) => void
  /** Number of threat scenarios whose treatment is open. */
  open: number
  openOnly: boolean
  onOpenOnly: (openOnly: boolean) => void
}

const focusRing = 'outline-none focus-visible:ring-3 focus-visible:ring-ring/50'

/** Where the threat scenarios sit in the risk matrix and how many have each risk value; both narrow the list below. */
export function RiskSummary({ threats, filter, onFilter, open, openOnly, onOpenOnly }: RiskSummaryProps) {
  const { t } = useTranslation()
  const count = (of: RiskFilter) => threats.filter((threat) => matchesFilter(threat, of)).length
  const toggle = (next: RiskFilter) => onFilter(isSameFilter(filter, next) ? null : next)
  const levels = [5, 4, 3, 2, 1].map((risk) => ({ risk, count: count({ risk }) }))
  const most = Math.max(1, ...levels.map((level) => level.count))

  return (
    <section aria-label={t('ui:riskOverview')} className="flex flex-wrap items-center gap-x-10 gap-y-6 rounded-lg border p-5">
      {/* Scrolls on narrow screens like the list below; the padding keeps the focus ring visible. */}
      <div className="-m-1 max-w-[calc(100%+0.5rem)] overflow-x-auto p-1">
        <MatrixGrid
          caption={t('ui:riskSummary.matrix')}
          className="border-spacing-1 text-xs"
          renderCell={(impact, feasibility) => {
            const risk = RISK_MATRIX[impact][feasibility]
            const field = { impact, feasibility }
            const threatsInField = count(field)
            const selected = isSameFilter(filter, field)
            return (
              <td key={feasibility} className="p-0">
                {threatsInField > 0 ? (
                  <button
                    type="button"
                    aria-pressed={selected}
                    aria-label={t('ui:riskSummary.field', { impact: t(impactLabel(impact) ?? ''), feasibility: t(FEASIBILITY[feasibility].label), risk, count: threatsInField })}
                    onClick={() => toggle(field)}
                    className={cn('flex h-10 w-18 cursor-pointer items-center justify-center rounded-md border transition-shadow hover:shadow-sm', focusRing, RISK_CLASSES[risk], selected && 'ring-2 ring-foreground')}
                  >
                    {/* A counter on the field, so it is not read as the risk value. */}
                    <span className="flex size-6 items-center justify-center rounded-full border border-current/25 bg-background text-xs font-semibold text-foreground tabular-nums">
                      {threatsInField}
                    </span>
                  </button>
                ) : (
                  <div className={cn('h-10 w-18 rounded-md border opacity-45', RISK_CLASSES[risk])} />
                )}
              </td>
            )
          }}
        />
      </div>
      <div className="min-w-52 flex-1 space-y-1">
        {/* A fixed height, so nothing moves when a filter is set. */}
        <div className="flex h-6 items-center justify-between px-2">
          <h2 className="text-[10px] font-medium tracking-wide text-muted-foreground uppercase">{t('ui:riskAssessment.assessed')}</h2>
          {(filter || openOnly) && (
            <Button type="button" variant="ghost" size="xs" className="-mr-2 text-muted-foreground" onClick={() => { onFilter(null); onOpenOnly(false) }}>{t('ui:riskSummary.showAll')}</Button>
          )}
        </div>
        <ul>
          {levels.map((level) => {
            const selected = isSameFilter(filter, { risk: level.risk })
            return (
              <li key={level.risk}>
                <button
                  type="button"
                  disabled={level.count === 0}
                  aria-pressed={selected}
                  aria-label={t('ui:riskSummary.level', level)}
                  onClick={() => toggle({ risk: level.risk })}
                  className={cn('flex h-8 w-full items-center gap-3 rounded-md px-2 text-sm enabled:cursor-pointer enabled:hover:bg-muted disabled:opacity-45', focusRing, selected && 'bg-muted')}
                >
                  <span className={cn('flex size-5 shrink-0 items-center justify-center rounded-full border text-xs font-medium tabular-nums', RISK_CLASSES[level.risk])}>{level.risk}</span>
                  <span className="h-1.5 flex-1 overflow-hidden rounded-full bg-muted">
                    <span className={cn('block h-full rounded-full', RISK_DOT_CLASSES[level.risk])} style={{ width: `${(level.count / most) * 100}%` }} />
                  </span>
                  <span className="w-5 text-right tabular-nums">{level.count}</span>
                </button>
              </li>
            )
          })}
        </ul>
        <div className="border-t pt-1">
          <button
            type="button"
            disabled={open === 0}
            aria-pressed={openOnly}
            onClick={() => onOpenOnly(!openOnly)}
            className={cn('flex h-8 w-full items-center justify-between rounded-md px-2 text-sm enabled:cursor-pointer enabled:hover:bg-muted disabled:opacity-45', focusRing, openOnly && 'bg-muted font-medium')}
          >
            <span>{t('ui:riskSummary.treatmentOpen')}</span>{' '}
            <span className="tabular-nums">{open}</span>
          </button>
        </div>
      </div>
    </section>
  )
}
