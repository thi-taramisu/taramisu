import { useTranslation } from 'react-i18next'
import { TriangleAlert } from 'lucide-react'
import { Tooltip, TooltipContent, TooltipTrigger } from '@/components/ui/tooltip'
import { categoryLabel } from '../damage-scenarios/impactScale'
import { EntityLink } from '../workspace/EntityLink'
import { formatEntityId } from '../workspace/entities'
import type { Uncertainty } from './riskOverview'

const keyOf = (uncertainty: Uncertainty) => `${uncertainty.kind}/${'attackPath' in uncertainty ? uncertainty.attackPath.id : uncertainty.damageScenario.id}`

/** What is open about the element, as the rest of a sentence that starts with it. */
function useReason() {
  const { t } = useTranslation()
  return (uncertainty: Uncertainty) => {
    switch (uncertainty.kind) {
      case 'PARTIAL_PATH': return t('ui:isAPartialAttackPathSoTheFeasibilityCanStillChange')
      case 'UNRATED_PATH': return t('ui:isNotRatedYetAndCanRaiseTheFeasibility')
      case 'UNTARGETED_DAMAGE': return t('ui:riskSummary.untargetedDamage')
      case 'UNRATED_IMPACT': return t('ui:riskSummary.unratedImpact', { categories: uncertainty.categories.map((category) => t(categoryLabel(category) ?? '')).join(', ') })
    }
  }
}

/** Mark next to a risk value that can still change; the tooltip says why, and the opened row says it with links. */
export function UncertaintyMark({ uncertainties }: { uncertainties: Uncertainty[] }) {
  const { t } = useTranslation()
  const reason = useReason()
  if (uncertainties.length === 0) return null
  return (
    <Tooltip>
      <TooltipTrigger asChild>
        <button type="button" aria-label={t('ui:riskSummary.canChange')} className="flex size-6 cursor-pointer items-center justify-center rounded-md text-muted-foreground outline-none hover:text-foreground focus-visible:ring-3 focus-visible:ring-ring/50">
          <TriangleAlert aria-hidden="true" className="size-3.5" />
        </button>
      </TooltipTrigger>
      <TooltipContent side="right" className="flex-col items-start gap-1 py-2">
        <span className="font-medium">{t('ui:riskSummary.canChange')}</span>
        {uncertainties.map((uncertainty) => (
          <span key={keyOf(uncertainty)}>
            {formatEntityId('attackPath' in uncertainty ? uncertainty.attackPath.code : uncertainty.damageScenario.code)} {reason(uncertainty)}
          </span>
        ))}
      </TooltipContent>
    </Tooltip>
  )
}

/** The same reasons as text, with links to where the rating is missing. */
export function UncertaintyNotes({ projectId, uncertainties }: { projectId: string; uncertainties: Uncertainty[] }) {
  const { t } = useTranslation()
  const reason = useReason()
  if (uncertainties.length === 0) return null
  return (
    <ul aria-label={t('ui:notesOnTheRiskValues')} className="grid gap-1 border-t px-5 py-2 text-muted-foreground">
      {uncertainties.map((uncertainty) => (
        <li key={keyOf(uncertainty)} className="flex items-start gap-2">
          <TriangleAlert aria-hidden="true" className="mt-0.5 size-3.5 shrink-0" />
          <span>
            {'attackPath' in uncertainty
              ? <EntityLink projectId={projectId} type="attack-paths" entity={uncertainty.attackPath} tab={uncertainty.kind === 'UNRATED_PATH' ? 'rating' : ''} />
              : <EntityLink projectId={projectId} type="damage-scenarios" entity={uncertainty.damageScenario} tab={uncertainty.kind === 'UNTARGETED_DAMAGE' ? 'relations' : 'impact'} />}{' '}
            {reason(uncertainty)}
          </span>
        </li>
      ))}
    </ul>
  )
}
