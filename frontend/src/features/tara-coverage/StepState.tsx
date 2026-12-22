import { useTranslation } from 'react-i18next'
import { Check, Flag } from 'lucide-react'
import { cn } from '@/lib/utils'
import type { StepCoverage } from './coverage'
import { STAGES } from '../projects/stages'

/** Number of a step, checked once it is done. The treatment stands apart from the numbered steps, so it has a flag in a neutral colour. */
export function StepMark({ coverage: { step, status } }: { coverage: StepCoverage }) {
  const index = STAGES.findIndex(({ key }) => key === step)
  const numbered = index >= 0
  return (
    <span
      aria-hidden="true"
      className={cn(
        'flex size-6 shrink-0 items-center justify-center rounded-full border bg-background text-xs font-medium text-muted-foreground tabular-nums',
        status === 'DONE' && (numbered ? 'border-primary bg-primary text-primary-foreground' : 'border-foreground bg-foreground text-background'),
        status === 'OPEN' && (numbered ? 'border-primary text-primary' : 'border-foreground text-foreground'),
      )}
    >
      {status === 'DONE' ? <Check className="size-3.5" /> : numbered ? index + 1 : <Flag className="size-3" />}
    </span>
  )
}

/** What is open in a step. Only open work stands out, most of all in the step to work on next. */
export function StepState({ coverage: { status, total, covered }, next }: { coverage: StepCoverage; next: boolean }) {
  const { t } = useTranslation()
  if (status !== 'OPEN') {
    const text = {
      LOADING: 'ui:loading',
      UNKNOWN: 'ui:coverage.unknown',
      NOT_STARTED: 'ui:coverage.notStarted',
      DONE: total === 0 ? 'ui:coverage.notNeeded' : 'ui:coverage.done',
    }
    return <span className="shrink-0 px-2 text-xs text-muted-foreground">{t(text[status])}</span>
  }
  return (
    <span className={cn('shrink-0 rounded-full border px-2 py-0.5 text-xs font-medium whitespace-nowrap tabular-nums', next ? 'border-primary bg-primary text-primary-foreground' : 'bg-background text-foreground')}>
      {t('ui:coverage.open', { count: total - covered })}
    </span>
  )
}
