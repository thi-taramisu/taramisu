import { useTranslation } from 'react-i18next'
import { Check, ChevronRight, TriangleAlert } from 'lucide-react'
import { Link } from 'react-router-dom'
import { Tooltip, TooltipContent, TooltipTrigger } from '@/components/ui/tooltip'
import { cn } from '@/lib/utils'
import { RiskBadge } from '../items/RiskBadge'
import type { Step, StepCoverage } from './coverage'

/** The steps of the TARA in their order with what they cover; the selected one narrows the list below to its gaps. */
export function CoverageSteps({ projectId, steps, risk, selected, onSelect }: { projectId: string; steps: StepCoverage[]; risk: number | null; selected: Step; onSelect: (step: Step) => void }) {
  const { t } = useTranslation()
  const heading = 'text-[11px] font-medium tracking-wide text-muted-foreground uppercase'
  return (
    <section aria-label={t('navigation.tabs.coverage')} className="@container overflow-hidden rounded-lg border">
      <div aria-hidden="true" className={cn('flex h-9 items-center justify-between border-b pr-13 pl-5', heading)}>
        <span>{t('ui:coverage.stepHeading')}</span>
        <span>{t('ui:coverage.coveredHeading')}</span>
      </div>
      <ol className="p-3">
        {steps.map((coverage, index) => (
          <StepRow key={coverage.step} coverage={coverage} number={index + 1} last={index === steps.length - 1} selected={coverage.step === selected} onSelect={() => onSelect(coverage.step)} />
        ))}
      </ol>
      {risk !== null && (
        <Link to={`/projects/${projectId}/risk-overview`} className="flex min-h-11 items-center gap-3 border-t bg-muted/30 px-5 py-2 text-sm outline-none hover:bg-muted/60 focus-visible:ring-3 focus-visible:ring-ring/50 focus-visible:ring-inset">
          <RiskBadge value={risk} prefix="" />
          <span className="flex-1 font-medium">{t('ui:coverage.highestRisk')}</span>
          <span className="text-muted-foreground">{t('navigation.tabs.riskOverview')}</span>
          <ChevronRight aria-hidden="true" className="size-3.5 shrink-0 text-muted-foreground" />
        </Link>
      )}
    </section>
  )
}

function StepRow({ coverage: { step, total, covered, elements, hints, status }, number, last, selected, onSelect }: { coverage: StepCoverage; number: number; last: boolean; selected: boolean; onSelect: () => void }) {
  const { t } = useTranslation()
  const label = t(`ui:coverage.steps.${step}.label`)
  const notStarted = status === 'NOT_STARTED'
  return (
    <li className="relative flex items-center">
      {/* Joins the numbers, as the steps build on each other. */}
      {!last && <span aria-hidden="true" className="absolute top-1/2 left-[1.1875rem] h-full w-px bg-border" />}
      <button
        type="button"
        aria-pressed={selected}
        aria-label={notStarted ? `${label}: ${t('ui:coverage.notStarted')}` : t('ui:coverage.step', { step: label, covered, total })}
        disabled={total === 0}
        onClick={onSelect}
        className={cn('flex min-h-11 min-w-0 flex-1 items-center gap-3 rounded-md px-2 py-1.5 text-left text-sm outline-none enabled:cursor-pointer enabled:hover:bg-muted/60 focus-visible:ring-3 focus-visible:ring-ring/50', selected && 'bg-muted enabled:hover:bg-muted')}
      >
        <span
          className={cn(
            'relative flex size-6 shrink-0 items-center justify-center rounded-full border bg-background text-xs font-medium tabular-nums',
            status === 'DONE' && 'border-foreground bg-foreground text-background',
            status === 'OPEN' && 'border-foreground',
            notStarted && 'text-muted-foreground',
          )}
        >
          {status === 'DONE' ? <Check aria-hidden="true" className="size-3.5" /> : number}
        </span>
        <span className="grid min-w-0 flex-1 @lg:grid-cols-[11rem_1fr] @lg:items-baseline @lg:gap-3">
          <span className={cn('truncate font-medium', notStarted && 'text-muted-foreground')}>{label}{elements ? <span className="ml-1.5 text-xs font-normal text-muted-foreground tabular-nums">{elements}</span> : null}</span>
          <span className="truncate text-xs text-muted-foreground">{t(`ui:coverage.steps.${step}.measure`)}</span>
        </span>
        {notStarted ? (
          <span className="text-xs text-muted-foreground">{t('ui:coverage.notStarted')}</span>
        ) : (
          <>
            <span className="hidden h-1.5 w-16 shrink-0 overflow-hidden rounded-full bg-foreground/12 @sm:block @lg:w-32">
              <span className="block h-full rounded-full bg-foreground/55" style={{ width: `${(covered / total) * 100}%` }} />
            </span>
            <span className="w-12 shrink-0 text-right tabular-nums">{covered}/{total}</span>
          </>
        )}
      </button>
      {/* Next to the button, as a tooltip needs its own trigger; the space stays, so the bars line up. */}
      <span className="flex w-8 shrink-0 justify-center">
        {hints > 0 && (
          <Tooltip>
            <TooltipTrigger asChild>
              <button type="button" aria-label={t('ui:coverage.hints', { count: hints, step: label })} onClick={onSelect} className="flex size-6 cursor-pointer items-center justify-center rounded-md text-muted-foreground outline-none hover:text-foreground focus-visible:ring-3 focus-visible:ring-ring/50">
                <TriangleAlert aria-hidden="true" className="size-3.5" />
              </button>
            </TooltipTrigger>
            <TooltipContent side="right" className="flex-col items-start gap-1 py-2">
              <span className="font-medium">{t('ui:coverage.hintTitle', { count: hints })}</span>
              <span>{t(`ui:coverage.steps.${step}.hint`)}</span>
            </TooltipContent>
          </Tooltip>
        )}
      </span>
    </li>
  )
}
