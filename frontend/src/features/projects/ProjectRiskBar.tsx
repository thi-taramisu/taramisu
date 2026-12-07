import { useTranslation } from 'react-i18next'
import { RISK_DOT_CLASSES } from '@/features/items/riskClasses'

const levels = [1, 2, 3, 4, 5, 0] as const
const color = (level: number) => level === 0 ? 'bg-rating-unknown-border' : RISK_DOT_CLASSES[level]

export function ProjectRiskBar({ counts, unrated }: { counts?: number[]; unrated: number }) {
  const { t } = useTranslation()
  const segments = counts ? levels.map(level => ({
    level, count: level === 0 ? unrated : counts[level - 1],
  })).filter(segment => segment.count > 0) : []
  const label = segments.length ? segments.map(({ level, count }) =>
    `${level ? t('ui:riskValueLabel', { risk: level }) : t('ui:notRated')}: ${count}`,
  ).join(', ') : t(counts ? 'workspace.notAssessed' : 'workspace.summaryUnavailable')

  return (
    <figure aria-label={`${t('workspace.riskDistribution')}: ${label}`} title={label} className="flex items-center gap-2">
      <figcaption className="text-xs text-muted-foreground">{t('workspace.riskDistribution')}</figcaption>
      <span className="flex h-1.5 flex-1 gap-px overflow-hidden rounded-full bg-muted-foreground/30">
        {segments.map(({ level, count }) => <span key={level} className={color(level)} style={{ flex: count }} />)}
      </span>
    </figure>
  )
}

export function ProjectRiskLegend() {
  const { t } = useTranslation()
  return (
    <ul aria-label={t('workspace.riskDistribution')} className="flex flex-wrap gap-x-4 gap-y-2 px-2 text-sm text-muted-foreground">
      {levels.map(level => (
        <li key={level} className="flex items-center gap-1.5">
          <span aria-hidden="true" className={`size-2.5 rounded-sm ${color(level)}`} />
          {level ? t('ui:riskValueLabel', { risk: level }) : t('ui:notRated')}
        </li>
      ))}
    </ul>
  )
}
