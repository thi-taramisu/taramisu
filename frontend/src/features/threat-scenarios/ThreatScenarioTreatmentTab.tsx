import { useCallback, useRef, useState, type MouseEvent, type ReactNode } from 'react'
import { CircleCheck, Pencil, Plus, Trash2, TriangleAlert } from 'lucide-react'
import { useTranslation } from 'react-i18next'
import { Link, useParams, useSearchParams } from 'react-router-dom'
import { TableSkeleton } from '@/components/loading/ContentSkeletons'
import { Button } from '@/components/ui/button'
import type { TreatmentDecision } from '../../api/models/threatScenario'
import { useThreatScenarioRisks } from '../../api/queries/items'
import { useProjectAccess } from '../../api/queries/projects'
import { useTreatmentDecisions } from '../../api/queries/treatment'
import { entityPath } from '../workspace/entities'
import { DeleteTreatmentDialog } from './DeleteTreatmentDialog'
import { TreatmentDialog, type TreatmentTask } from './TreatmentDialog'
import { TreatedRisk } from './TreatedRisk'
import { TREATMENT_OPTIONS, riskName, treatmentView, type RiskToTreat } from './treatmentView'

type Action = ({ kind: 'decide' } & TreatmentTask) | { kind: 'delete'; decision: TreatmentDecision }

/** Treatment tab of a threat scenario: each of its risks with how it is treated [RQ-15-17]. */
export function ThreatScenarioTreatmentTab() {
  const { t } = useTranslation()
  const { projectId = '', entityId = '' } = useParams()
  const risks = useThreatScenarioRisks(projectId, entityId)
  const decisions = useTreatmentDecisions(projectId, entityId)

  if (!risks.data || !decisions.data) {
    if (!risks.isError && !decisions.isError) return <TableSkeleton label={t('ui:treatment.loading')} />
    const retry = () => { for (const query of [risks, decisions]) if (query.isError) void query.refetch() }
    return (
      <div className="flex flex-wrap items-center gap-2">
        <p role="alert" className="text-sm text-destructive">{t('ui:treatment.loadError')}</p>
        <Button type="button" variant="outline" size="sm" disabled={risks.isFetching || decisions.isFetching} onClick={retry}>{t('ui:retry')}</Button>
      </div>
    )
  }
  return <Treatment key={entityId} projectId={projectId} threatScenarioId={entityId} {...treatmentView(risks.data, decisions.data)} />
}

function Treatment({ projectId, threatScenarioId, risks, unassigned }: { projectId: string; threatScenarioId: string } & ReturnType<typeof treatmentView>) {
  const { t } = useTranslation()
  const { canEdit } = useProjectAccess(projectId)
  const [params] = useSearchParams()
  const selectedRisk = params.get('risk')
  const focusSelectedRisk = useCallback((element: HTMLLIElement | null) => element?.focus(), [])
  const [action, setAction] = useState<Action>()
  const heading = useRef<HTMLHeadingElement>(null)
  const opener = useRef<HTMLElement | null>(null)
  const open = risks.filter((risk) => risk.decisions.length === 0)

  const start = (next: Action) => (event: MouseEvent<HTMLElement>) => {
    opener.current = event.currentTarget
    setAction(next)
  }
  const dialog = {
    projectId,
    threatScenarioId,
    onClose: () => setAction(undefined),
    // The button is gone once its risk is decided or its decision is deleted.
    returnFocus: () => (opener.current?.isConnected ? opener.current : heading.current)?.focus(),
  }
  const edit = (decision: TreatmentDecision, of: string, choices: RiskToTreat[]) => canEdit && (
    <DecisionActions
      name={t('ui:treatment.decisionOf', { option: t(`ui:treatment.options.${decision.treatment_option}.name`), risk: of })}
      onEdit={start({ kind: 'decide', decision, risks: choices, selected: choices.filter((risk) => risk.id === decision.risk_value_id).map((risk) => risk.id) })}
      onDelete={start({ kind: 'delete', decision })}
    />
  )

  return (
    <div className="@container max-w-4xl space-y-4 pb-6">
      <section aria-labelledby="treatment" className="overflow-hidden rounded-lg border">
        <div className="flex flex-wrap items-center justify-between gap-x-4 gap-y-3 border-b bg-muted/50 px-4 py-3">
          <div className="min-w-56 flex-1">
            <div className="flex flex-wrap items-center gap-x-2 gap-y-1">
              <h2 id="treatment" ref={heading} tabIndex={-1} className="text-sm font-medium outline-none">{t('ui:treatment.heading')}</h2>
              {risks.length > 0 && (open.length > 0
                ? <span className="rounded-full border bg-background px-2 py-0.5 text-xs font-medium tabular-nums">{t('ui:treatment.openOf', { open: open.length, total: risks.length })}</span>
                : <span className="flex items-center gap-1 text-xs text-muted-foreground"><CircleCheck aria-hidden="true" className="size-3.5 text-primary" />{t('ui:treatment.allDecided')}</span>)}
            </div>
            <p className="mt-0.5 text-xs text-muted-foreground">{t('ui:treatment.explanation')} {t('ui:riskAssessment.decisionMeaning')} {t('ui:riskAssessment.noResidual')}</p>
          </div>
          {canEdit && open.length > 1 && (
            <Button type="button" size="sm" onClick={start({ kind: 'decide', risks: open, selected: open.map((risk) => risk.id) })}>
              {t('ui:treatment.decideAll', { count: open.length })}
            </Button>
          )}
        </div>
        {risks.length === 0 ? (
          <p className="px-4 py-6 text-sm text-muted-foreground">
            {t('ui:treatment.noRisks')}{' '}
            <Link to={`${entityPath(projectId, 'threat-scenarios', threatScenarioId)}/risks`} className="underline">{t('ui:treatment.toRisks')}</Link>
          </p>
        ) : (
          <ul className="divide-y">
            {risks.map((risk) => (
              <li
                key={risk.id}
                ref={risk.id === selectedRisk ? focusSelectedRisk : undefined}
                tabIndex={risk.id === selectedRisk ? -1 : undefined}
                className="grid scroll-my-4 gap-x-6 gap-y-3 px-4 py-3 focus:bg-muted/50 focus:outline-none @2xl:grid-cols-[minmax(0,2fr)_minmax(0,3fr)]"
              >
                <TreatedRisk risk={risk} />
                {risk.decisions.length > 0 ? (
                  <div className="grid gap-3">
                    {risk.decisions.map((decision) => <Decision key={decision.id} decision={decision}>{edit(decision, riskName(t, risk), [risk])}</Decision>)}
                    {canEdit && risk.decisions.length < TREATMENT_OPTIONS.length && (
                      <Button type="button" variant="ghost" size="xs" className="-ml-2 justify-self-start text-muted-foreground" aria-label={`${t('ui:treatment.addOption')}: ${riskName(t, risk)}`} onClick={start({ kind: 'decide', risks: [risk], selected: [risk.id] })}>
                        <Plus aria-hidden="true" />{t('ui:treatment.addOption')}
                      </Button>
                    )}
                  </div>
                ) : (
                  <div className="flex min-h-8 items-center justify-between gap-3">
                    <span className="text-sm text-muted-foreground">{t('ui:treatment.undecided')}</span>
                    {canEdit && (
                      <Button type="button" variant="outline" size="sm" aria-label={`${t('ui:treatment.decide')}: ${riskName(t, risk)}`} onClick={start({ kind: 'decide', risks: open, selected: [risk.id] })}>
                        {t('ui:treatment.decide')}
                      </Button>
                    )}
                  </div>
                )}
              </li>
            ))}
          </ul>
        )}
      </section>
      {unassigned.length > 0 && (
        <section aria-labelledby="unassigned-decisions" className="overflow-hidden rounded-lg border">
          <div className="flex items-start gap-2 border-b bg-muted/50 px-4 py-3">
            <TriangleAlert aria-hidden="true" className="mt-0.5 size-4 shrink-0 text-muted-foreground" />
            <div>
              <h2 id="unassigned-decisions" className="text-sm font-medium">{t('ui:treatment.unassigned')}</h2>
              <p className="mt-0.5 text-xs text-muted-foreground">{t('ui:treatment.unassignedExplanation')}</p>
            </div>
          </div>
          <ul className="divide-y">
            {unassigned.map((decision) => (
              <li key={decision.id} className="px-4 py-3">
                <Decision decision={decision}>{edit(decision, t('ui:treatment.unassigned'), risks)}</Decision>
              </li>
            ))}
          </ul>
        </section>
      )}
      {action?.kind === 'decide' && <TreatmentDialog {...dialog} decision={action.decision} risks={action.risks} selected={action.selected} />}
      {action?.kind === 'delete' && <DeleteTreatmentDialog {...dialog} decision={action.decision} />}
    </div>
  )
}

/** The chosen option with its rationale; `children` are the actions on it. */
function Decision({ decision, children }: { decision: TreatmentDecision; children: ReactNode }) {
  const { t } = useTranslation()
  const Icon = TREATMENT_OPTIONS.find(({ value }) => value === decision.treatment_option)?.icon ?? CircleCheck
  return (
    <div className="flex items-start gap-3">
      <div className="min-w-0 flex-1">
        <p className="flex min-h-6 flex-wrap items-center gap-x-2 text-sm font-medium">
          <Icon aria-hidden="true" className="size-4 shrink-0 text-muted-foreground" />
          {t(`ui:treatment.options.${decision.treatment_option}.name`)}
          {decision.is_cybersecurity_claim && <span className="rounded-full bg-muted px-2 py-0.5 text-xs font-normal text-muted-foreground">{t('ui:treatment.claim')}</span>}
        </p>
        {decision.decision_rationale && <p className="mt-0.5 text-sm whitespace-pre-wrap text-muted-foreground wrap-anywhere">{decision.decision_rationale}</p>}
      </div>
      {children}
    </div>
  )
}

function DecisionActions({ name, onEdit, onDelete }: { name: string; onEdit: (event: MouseEvent<HTMLElement>) => void; onDelete: (event: MouseEvent<HTMLElement>) => void }) {
  const { t } = useTranslation()
  return (
    <div className="flex shrink-0 gap-1">
      <Button type="button" variant="ghost" size="icon-xs" className="text-muted-foreground" aria-label={t('ui:treatment.editNamed', { name })} title={t('ui:edit')} onClick={onEdit}><Pencil aria-hidden="true" /></Button>
      <Button type="button" variant="ghost" size="icon-xs" className="text-muted-foreground" aria-label={t('ui:treatment.deleteNamed', { name })} title={t('ui:treatment.delete')} onClick={onDelete}><Trash2 aria-hidden="true" /></Button>
    </div>
  )
}
