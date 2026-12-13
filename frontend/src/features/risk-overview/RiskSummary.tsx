import { useState } from 'react'
import { useTranslation } from 'react-i18next'
import { Button } from '@/components/ui/button'
import { cn } from '@/lib/utils'
import { RISK_MATRIX } from '../../api/riskMatrix'
import { FEASIBILITY } from '../attack-paths/attackFeasibility'
import { impactLabel } from '../damage-scenarios/impactScale'
import { RISK_DOT_CLASSES, RISK_FIELD_CLASSES } from '../items/riskClasses'
import { MatrixGrid } from '../threat-scenarios/RiskMatrix'
import { isSameFilter, matchesFilter, type RatedThreat, type RiskFilter } from './riskOverview'

interface RiskSummaryProps {
  threats: RatedThreat[]
  notRated: number
  filter: RiskFilter | null
  onFilter: (filter: RiskFilter | null) => void
}

/**
 * Where the threat scenarios sit in the risk matrix and how many have each risk value. Both narrow the list below, and
 * pointing at one shows what belongs to it in the other.
 */
export function RiskSummary({ threats, notRated, filter, onFilter }: RiskSummaryProps) {
  const { t } = useTranslation()
  const [pointed, setPointed] = useState<RiskFilter | null>(null)
  const highlight = pointed ?? filter
  const count = (of: RiskFilter) => threats.filter((threat) => matchesFilter(threat, of)).length
  const levels = [5, 4, 3, 2, 1].map((risk) => ({ risk, count: count({ risk }) }))
  const most = Math.max(1, ...levels.map((level) => level.count))

  /** What a field and a risk value share as filters: toggling, and the highlight while pointed at or focused. */
  const filterProps = (of: RiskFilter) => ({
    type: 'button' as const,
    'aria-pressed': isSameFilter(filter, of),
    onClick: () => onFilter(isSameFilter(filter, of) ? null : of),
    onMouseEnter: () => setPointed(of),
    onMouseLeave: () => setPointed(null),
    onFocus: () => setPointed(of),
    onBlur: () => setPointed(null),
  })
  const dimmed = 'opacity-30'
  const base = 'cursor-pointer outline-none transition-[opacity,box-shadow] motion-reduce:transition-none focus-visible:ring-3 focus-visible:ring-ring/50'

  return (
    <section aria-label={t('ui:riskOverview')} className="flex flex-wrap items-center gap-x-10 gap-y-6 rounded-lg border p-5">
      <MatrixGrid
        caption={t('ui:riskSummary.matrix')}
        className="text-xs"
        renderCell={(impact, feasibility) => {
          const risk = RISK_MATRIX[impact][feasibility]
          const field = { impact, feasibility }
          const threatsInField = count(field)
          const highlighted = !highlight || ('risk' in highlight ? highlight.risk === risk : isSameFilter(highlight, field))
          const cell = cn('relative flex h-12 w-18 items-center justify-center rounded-md', RISK_FIELD_CLASSES[risk], !highlighted && dimmed)
          // The colour always comes with the risk value, small in the corner; the large number counts threat scenarios.
          const value = <span className="absolute top-1 left-1.5 text-[10px] leading-none tabular-nums opacity-70">{risk}</span>
          return (
            <td key={feasibility} className="p-0">
              {threatsInField > 0 ? (
                <button
                  {...filterProps(field)}
                  aria-label={t('ui:riskSummary.field', { impact: t(impactLabel(impact) ?? ''), feasibility: t(FEASIBILITY[feasibility].label), risk, count: threatsInField })}
                  className={cn(cell, base, isSameFilter(filter, field) && 'ring-2 ring-foreground')}
                >
                  {value}
                  <span className="text-lg font-semibold tabular-nums">{threatsInField}</span>
                </button>
              ) : (
                <div className={cell}>{value}</div>
              )}
            </td>
          )
        }}
      />
      <div className="min-w-52 flex-1 space-y-1">
        <h2 className="px-2 text-[10px] font-medium tracking-wide text-muted-foreground uppercase">{t('ui:risk')}</h2>
        <ul>
          {levels.map((level) => {
            const of = { risk: level.risk }
            const highlighted = !highlight || ('risk' in highlight ? isSameFilter(highlight, of) : RISK_MATRIX[highlight.impact][highlight.feasibility] === level.risk)
            return (
              <li key={level.risk}>
                <button
                  {...filterProps(of)}
                  disabled={level.count === 0}
                  aria-label={t('ui:riskSummary.level', level)}
                  className={cn(base, 'flex h-8 w-full items-center gap-3 rounded-md px-2 text-sm disabled:cursor-default', isSameFilter(filter, of) && 'bg-muted', (!highlighted || level.count === 0) && dimmed)}
                >
                  <span className={cn('flex size-5 shrink-0 items-center justify-center rounded text-xs font-medium tabular-nums', RISK_FIELD_CLASSES[level.risk])}>{level.risk}</span>
                  <span className="flex flex-1 items-center gap-2">
                    {level.count > 0 && <span className={cn('h-2 rounded-full', RISK_DOT_CLASSES[level.risk])} style={{ width: `${(level.count / most) * 80}%` }} />}
                    <span className="tabular-nums">{level.count}</span>
                  </span>
                </button>
              </li>
            )
          })}
        </ul>
        {/* A fixed height, so nothing moves when a filter is set. */}
        <div className="flex h-7 items-center justify-between px-2 text-xs text-muted-foreground">
          {notRated > 0 && <span>{t('ui:riskSummary.notRated', { count: notRated })}</span>}
          {filter && <Button type="button" variant="ghost" size="xs" className="-mr-2 ml-auto" onClick={() => onFilter(null)}>{t('ui:riskSummary.showAll')}</Button>}
        </div>
      </div>
    </section>
  )
}
