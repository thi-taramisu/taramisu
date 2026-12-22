import { useTranslation } from 'react-i18next'
import { categoryLabel, impactLabel } from '../damage-scenarios/impactScale'
import { RiskBadge } from '../items/RiskBadge'
import { formatEntityId } from '../workspace/entities'
import type { RiskToTreat } from './treatmentView'

/** What a risk value stands for: its category and impact, and the damage scenario it comes from. */
export function TreatedRisk({ risk }: { risk: RiskToTreat }) {
  const { t } = useTranslation()
  return (
    <span className="flex min-w-0 items-start gap-3 text-sm">
      <span className="flex min-h-6 shrink-0 items-center"><RiskBadge value={risk.score} prefix={t('ui:riskAssessment.assessed')} /></span>{' '}
      <span className="min-w-0">
        <span className="flex min-h-6 flex-wrap items-center gap-x-1.5">
          <span className="font-medium">{t(categoryLabel(risk.category) ?? '')}</span>{' '}
          <span className="text-muted-foreground">· {t(impactLabel(risk.impact) ?? '')}</span>
        </span>{' '}
        <span className="block text-xs text-muted-foreground">
          <span className="font-mono">{formatEntityId(risk.damageScenario.code)}</span> {risk.damageScenario.name}
        </span>
      </span>
    </span>
  )
}
