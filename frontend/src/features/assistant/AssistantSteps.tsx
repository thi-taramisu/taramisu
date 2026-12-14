import { Check, CircleAlert, Loader2 } from 'lucide-react'
import { cn } from '@/lib/utils'
import type { AssistantStep } from '../../api/queries/assistant'

/** "Reading the item definitions of Headlamp ECU…", then "Read …" or "Could not read …" (#518). */
function stepText({ label, record, state }: AssistantStep): string {
  const what = record ? `the ${label} of ${record}` : `the ${label}`
  if (state === 'reading') return `Reading ${what}…`
  if (state === 'read') return `Read ${what}`
  return `Could not read ${what}`
}

/** The steps of a question in order, failed ones marked. */
export function StepList({ steps }: { steps: AssistantStep[] }) {
  return (
    <ol aria-label="Steps" className="space-y-0.5 text-xs text-muted-foreground">
      {steps.map((step, i) => (
        <li key={i} className={cn('flex items-start gap-1.5', step.state === 'failed' && 'text-destructive')}>
          {step.state === 'reading' && <Loader2 className="mt-0.5 size-3 shrink-0 animate-spin" aria-hidden />}
          {step.state === 'read' && <Check className="mt-0.5 size-3 shrink-0" aria-hidden />}
          {step.state === 'failed' && <CircleAlert className="mt-0.5 size-3 shrink-0" aria-hidden />}
          <span>{stepText(step)}</span>
        </li>
      ))}
    </ol>
  )
}

/** The steps under an answer, collapsed, so the answer stays in front. */
export function AnswerSteps({ steps }: { steps: AssistantStep[] }) {
  if (!steps.length) return null
  const failed = steps.filter((step) => step.state === 'failed').length
  return (
    <details className="mt-0.5 text-xs text-muted-foreground">
      <summary className="cursor-pointer select-none">
        {steps.length === 1 ? '1 step' : `${steps.length} steps`}
        {failed > 0 && `, ${failed} failed`}
      </summary>
      <div className="mt-1 pl-1">
        <StepList steps={steps} />
      </div>
    </details>
  )
}
