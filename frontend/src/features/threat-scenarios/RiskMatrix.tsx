import type { ReactNode } from 'react'
import { useTranslation } from 'react-i18next'
import type { AttackFeasibility } from '../../api/models/attackPath'
import { cn } from '@/lib/utils'
import { FEASIBILITY } from '../attack-paths/attackFeasibility'
import { IMPACT_SCALE } from '../damage-scenarios/impactScale'
import { RISK_CLASSES } from '../items/riskClasses'
import { FEASIBILITY_ORDER, RISK_MATRIX, type RatedImpact } from '../../api/riskMatrix'

interface MatrixGridProps {
  caption: string
  /** The `<td>` of a field. */
  renderCell: (impact: RatedImpact, feasibility: AttackFeasibility) => ReactNode
  /** Row and column to emphasize. */
  impact?: RatedImpact
  feasibility?: AttackFeasibility
  className?: string
}

/** Axes of the risk matrix, as in a chart: impact rises upwards and feasibility to the right, so the highest risk is at the top right. */
export function MatrixGrid({ caption, renderCell, impact, feasibility, className }: MatrixGridProps) {
  const { t } = useTranslation()
  const axis = 'text-[10px] font-medium tracking-wide text-muted-foreground uppercase'
  return (
    <table className={cn('border-separate border-spacing-0.5 text-[11px]', className)}>
      <caption className="sr-only">{caption}</caption>
      <tbody className="striped-rows">
        {IMPACT_SCALE.map((row, index) => (
          <tr key={row.value}>
            {/* The axis label runs up the left side; the row headers already name each impact level. */}
            {index === 0 && (
              <td rowSpan={IMPACT_SCALE.length} aria-hidden="true" className={cn(axis, 'w-4 min-w-4 pr-1 text-center align-middle')}>
                <span className="inline-block rotate-180 leading-none [writing-mode:vertical-rl]">{t('navigation.tabs.impact')}</span>
              </td>
            )}
            <th scope="row" className={cn('pr-2 text-right font-normal', row.value === impact ? 'font-semibold text-foreground' : 'text-muted-foreground')}>
              {t(row.label)}
            </th>
            {FEASIBILITY_ORDER.map((level) => renderCell(row.value, level))}
          </tr>
        ))}
      </tbody>
      <tfoot>
        <tr>
          {/* One corner below the vertical axis label and the impact levels. */}
          <th scope="col" colSpan={2} rowSpan={2}>
            <span className="sr-only">{t('ui:impactLevel')}</span>
          </th>
          {FEASIBILITY_ORDER.map((level) => (
            <th key={level} scope="col" className={cn('px-0.5 pt-0.5 font-normal whitespace-nowrap', level === feasibility ? 'font-semibold text-foreground' : 'text-muted-foreground')}>
              {t(FEASIBILITY[level].label)}
            </th>
          ))}
        </tr>
        <tr>
          <th scope="colgroup" colSpan={FEASIBILITY_ORDER.length} className={cn(axis, 'pt-1 text-center')}>{t('ui:attackFeasibility')}</th>
        </tr>
      </tfoot>
    </table>
  )
}

/** The risk matrix with the row of the impact, the column of the feasibility and their cell marked (TS Risks wireframe). */
export function RiskMatrix({ impact, feasibility }: { impact: RatedImpact; feasibility: AttackFeasibility }) {
  const { t } = useTranslation()
  return (
    <MatrixGrid
      caption={t('ui:riskMatrixImpactAttackFeasibility')}
      impact={impact}
      feasibility={feasibility}
      renderCell={(row, level) => {
        const value = RISK_MATRIX[row][level]
        const current = row === impact && level === feasibility
        // The row and the column of the inputs are outlined, so the lookup can be followed in the scheme's colours.
        const onPath = row === impact || level === feasibility
        return (
          <td
            key={level}
            aria-current={current || undefined}
            className={cn(
              'h-6 w-11 rounded border text-center font-medium tabular-nums',
              RISK_CLASSES[value],
              current ? 'ring-2 ring-foreground ring-offset-1 ring-offset-background' : onPath && 'ring-1 ring-foreground/30',
            )}
          >
            {value}
            {current && <span className="sr-only"> {t('ui:thisRiskValue')}</span>}
          </td>
        )
      }}
    />
  )
}
