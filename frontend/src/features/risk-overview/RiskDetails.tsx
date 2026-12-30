import type { ReactNode } from 'react'
import { useTranslation } from 'react-i18next'
import { cn } from '@/lib/utils'
import { CIA_PROPERTIES } from '../assets/ciaProperties'
import { FEASIBILITY, FEASIBILITY_DOT_CLASSES } from '../attack-paths/attackFeasibility'
import { IMPACT_DOT_CLASSES, impactLabel } from '../damage-scenarios/impactScale'
import { EntityLink } from '../workspace/EntityLink'
import type { RatedThreat } from './riskOverview'
import { UncertaintyNotes } from './Uncertainties'

/** Where a risk value comes from, as on the Risks tab of the threat scenario: what is attacked, the damage and the way there. */
export function RiskDetails({ projectId, row }: { projectId: string; row: RatedThreat }) {
  const { t } = useTranslation()
  const assets = new Map(row.causes.map(({ asset }) => [asset.id, asset]))
  const properties = CIA_PROPERTIES.filter(({ value }) => row.causes.some((cause) => cause.property === value))
  return (
    <div className="@container bg-muted/30">
      {/* Side by side where the list is wide enough, whatever the width of the window. */}
      <dl className="grid divide-y border-t @lg:grid-cols-3 @lg:divide-x @lg:divide-y-0">
        <Detail label={t('entities.assets')} value={properties.map(({ label }) => t(label)).join(', ') || '–'}>
          {[...assets.values()].map((asset) => <EntityLink key={asset.id} projectId={projectId} type="assets" entity={asset} />)}
        </Detail>
        <Detail label={t('entities.damage-scenarios')} dot={IMPACT_DOT_CLASSES[row.impact]} value={t(impactLabel(row.impact) ?? '')}>
          {row.damageScenarios.map((scenario) => <EntityLink key={scenario.id} projectId={projectId} type="damage-scenarios" entity={scenario} tab="impact" />)}
        </Detail>
        <Detail label={t('entities.attack-paths')} dot={FEASIBILITY_DOT_CLASSES[row.feasibility]} value={t(FEASIBILITY[row.feasibility].label)}>
          <EntityLink projectId={projectId} type="attack-paths" entity={row.attackPath} tab="rating" />
        </Detail>
      </dl>
      <UncertaintyNotes projectId={projectId} uncertainties={row.uncertainties} />
    </div>
  )
}

function Detail({ label, dot, value, children }: { label: string; dot?: string; value: string; children: ReactNode }) {
  return (
    <div className="grid content-start gap-1.5 px-5 py-3">
      <dt className="text-[11px] font-medium tracking-wide text-muted-foreground uppercase">{label}</dt>
      <dd className="flex items-center gap-2 font-medium">
        {dot && <span aria-hidden="true" className={cn('size-2 shrink-0 rounded-full', dot)} />}
        {value}
      </dd>
      <dd className="grid gap-1">{children}</dd>
    </div>
  )
}
