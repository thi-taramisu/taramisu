import type { TFunction } from 'i18next'
import { useTranslation } from 'react-i18next'
import { Check, CircleAlert, Loader2 } from 'lucide-react'
import { cn } from '@/lib/utils'
import type { AssistantStep } from '../../api/queries/assistant'

/** The backend names what a step reads in English; a label the panel does not know yet is shown as it is. */
function stepLabel(label: string, t: TFunction): string {
  switch (label) {
    case 'project list': return t('assistant.projectList')
    case 'project details': return t('assistant.projectDetails')
    case 'item definitions': return t('assistant.itemDefinitions')
    case 'assets': return t('assistant.assets')
    case 'cybersecurity properties': return t('assistant.cybersecurityProperties')
    case 'damage scenarios': return t('assistant.damageScenarios')
    case 'impact ratings': return t('assistant.impactRatings')
    case 'damage scenario links': return t('assistant.damageScenarioLinks')
    case 'project data': return t('assistant.projectData')
    default: return label
  }
}

/** "Reading the item definitions of Headlamp ECU…", then "Read …" or "Could not read …" (#518). */
function stepText({ label, record, state }: AssistantStep, t: TFunction): string {
  const name = stepLabel(label, t)
  const what = record ? t('assistant.stepOfRecord', { label: name, record }) : name
  if (state === 'reading') return t('assistant.stepReading', { what })
  if (state === 'read') return t('assistant.stepRead', { what })
  return t('assistant.stepFailed', { what })
}

/** The steps of a question in order, failed ones marked. */
export function StepList({ steps }: { steps: AssistantStep[] }) {
  const { t } = useTranslation()
  return (
    <ol aria-label={t('assistant.steps')} className="space-y-0.5 text-xs text-muted-foreground">
      {steps.map((step, i) => (
        <li key={i} className={cn('flex items-start gap-1.5', step.state === 'failed' && 'text-destructive')}>
          {step.state === 'reading' && <Loader2 className="mt-0.5 size-3 shrink-0 animate-spin" aria-hidden />}
          {step.state === 'read' && <Check className="mt-0.5 size-3 shrink-0" aria-hidden />}
          {step.state === 'failed' && <CircleAlert className="mt-0.5 size-3 shrink-0" aria-hidden />}
          <span>{stepText(step, t)}</span>
        </li>
      ))}
    </ol>
  )
}

/** The steps under an answer, collapsed, so the answer stays in front. */
export function AnswerSteps({ steps }: { steps: AssistantStep[] }) {
  const { t } = useTranslation()
  if (!steps.length) return null
  const failed = steps.filter((step) => step.state === 'failed').length
  return (
    <details className="mt-0.5 text-xs text-muted-foreground">
      <summary className="cursor-pointer select-none">
        {t('assistant.stepCount', { count: steps.length })}
        {failed > 0 && `, ${t('assistant.stepsFailed', { count: failed })}`}
      </summary>
      <div className="mt-1 pl-1">
        <StepList steps={steps} />
      </div>
    </details>
  )
}
