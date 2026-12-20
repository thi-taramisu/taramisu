import { useTranslation } from 'react-i18next'
import { ChevronRight, TriangleAlert } from 'lucide-react'
import { Link } from 'react-router-dom'
import { Tooltip, TooltipContent, TooltipTrigger } from '@/components/ui/tooltip'
import { cn } from '@/lib/utils'
import { RiskBadge } from '../items/RiskBadge'
import type { StepCoverage } from './coverage'
import { STAGES, stepLabel, type Step } from '../projects/stages'
import { StepMark, StepState } from './StepState'

interface CoverageStepsProps {
  projectId: string
  steps: StepCoverage[]
  risk: number | null
  /** Number of items that are loaded so far; undefined once all are. */
  loaded?: { count: number; total: number }
  /** The step to work on; undefined once nothing is open. */
  next?: Step
  selected: Step
  onSelect: (step: Step) => void
}

/** The steps of the TARA along an upright bar in the colours of the project list; the selected one narrows the list below to its gaps. */
export function CoverageSteps({ projectId, steps, risk, loaded, next, selected, onSelect }: CoverageStepsProps) {
  const { t } = useTranslation()
  return (
    <section aria-label={t('navigation.tabs.coverage')} className="@container overflow-hidden rounded-lg border">
      <ol className="grid grid-cols-1 gap-2 py-4 pr-3 pl-5">
        {steps.map((coverage) => (
          <li key={coverage.step} className={cn(coverage.step === 'treatment' && '-mr-3 -ml-5 mt-2 border-t pt-4 pr-3 pl-5')}>
            <StepRow coverage={coverage} next={coverage.step === next} selected={coverage.step === selected} onSelect={() => onSelect(coverage.step)} />
          </li>
        ))}
      </ol>
      {/* In place of the highest risk, which is only known with all items. */}
      {loaded && (
        <div className="flex min-h-11 items-center gap-3 border-t bg-muted/30 px-5 py-2 text-sm text-muted-foreground">
          <progress
            value={loaded.count}
            max={loaded.total}
            aria-label={t('ui:loading')}
            aria-valuetext={t('ui:coverage.itemsLoaded', { loaded: loaded.count, count: loaded.total })}
            className="h-1.5 w-24 shrink-0 appearance-none overflow-hidden rounded-full border-0 bg-primary/10 [&::-moz-progress-bar]:bg-primary [&::-webkit-progress-bar]:bg-transparent [&::-webkit-progress-value]:bg-primary"
          />
          <span aria-hidden="true" className="tabular-nums">{t('ui:coverage.itemsLoaded', { loaded: loaded.count, count: loaded.total })}</span>
        </div>
      )}
      {!loaded && risk !== null && (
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

function StepRow({ coverage, next, selected, onSelect }: { coverage: StepCoverage; next: boolean; selected: boolean; onSelect: () => void }) {
  const { t } = useTranslation()
  const { step, share, elements, hints, status } = coverage
  // Set apart from the five steps: the decisions follow from the risks, and the project list does not count them.
  const stage = STAGES.find(({ key }) => key === step)
  const label = t(stepLabel(step))
  const notStarted = status === 'NOT_STARTED'
  return (
    <div className="flex items-center gap-3">
      <span aria-hidden="true" className={cn('w-2.5 shrink-0 self-stretch overflow-hidden rounded-[3px]', stage ? `bg-primary/10 ${stage.color}` : 'bg-foreground/10 text-foreground/55')}>
        {share > 0 && <span className="block w-full bg-current" style={{ height: `${share * 100}%` }} />}
      </span>
      <button
        type="button"
        aria-pressed={selected}
        onClick={onSelect}
        className={cn('flex min-h-13 min-w-0 flex-1 items-center gap-3 rounded-md px-2 py-1.5 text-left text-sm outline-none cursor-pointer hover:bg-muted/60 focus-visible:ring-3 focus-visible:ring-ring/50', selected && 'bg-muted hover:bg-muted', notStarted && 'text-muted-foreground')}
      >
        <StepMark coverage={coverage} />
        {/* The spaces are only for the accessible name. */}
        <span className="grid min-w-0 flex-1 @lg:grid-cols-[11rem_1fr] @lg:items-baseline @lg:gap-3">
          <span className="font-medium">{label}{elements ? <>{' '}<span className="ml-0.5 text-xs font-normal text-muted-foreground tabular-nums">{elements}</span></> : null}</span>{' '}
          <span className="text-xs text-muted-foreground">{t(`ui:coverage.steps.${step}.task`)}</span>
        </span>{' '}
        <span className="flex shrink-0 justify-end @lg:ml-3 @lg:w-20"><StepState coverage={coverage} next={next} /></span>
      </button>
      {/* Next to the button, as a tooltip needs its own trigger; the space stays, so the states line up. */}
      <span className="-ml-3 flex w-8 shrink-0 justify-center">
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
    </div>
  )
}
