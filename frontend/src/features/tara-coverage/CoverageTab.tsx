import { useTranslation } from 'react-i18next'
import { useLocation, useNavigate, useParams } from 'react-router-dom'
import { Button } from '@/components/ui/button'
import { useProjectAnalysis, useProjectTree } from '../../api/queries/items'
import { coverageOf, currentStep, highestRisk, type Step } from './coverage'
import { CoverageFindings } from './CoverageFindings'
import { CoverageSteps } from './CoverageSteps'

/** Coverage of the project page: how far each step of the TARA is, and what the selected step is still missing. */
export function CoverageTab() {
  const { t } = useTranslation()
  const { projectId = '' } = useParams()
  const { pathname, search, state } = useLocation()
  const navigate = useNavigate()
  // In the history entry, so going back from an element returns to the step it was opened from.
  const select = (step: Step) => navigate({ pathname, search }, { replace: true, state: { step } })
  const tree = useProjectTree(projectId)
  const analysis = useProjectAnalysis(projectId, tree.data)

  // A missing item would look like a gap that is closed, so nothing is counted then.
  if (analysis.isError || (tree.isError && !tree.data)) {
    // The tree too, as an item that was deleted meanwhile would fail again.
    const retry = () => { void tree.refetch().then(analysis.retry) }
    return (
      <div className="flex flex-wrap items-center gap-2">
        <p role="alert" className="text-sm text-destructive">{t('ui:loadElementsError')}</p>
        <Button type="button" variant="outline" size="sm" disabled={tree.isFetching || analysis.isFetching} onClick={retry}>{t('ui:retry')}</Button>
      </div>
    )
  }
  if (!tree.data || analysis.isPending) return <output className="text-sm text-muted-foreground">{t('ui:loading')}</output>
  if (tree.data.length === 0) return <p className="max-w-3xl rounded-lg border border-dashed p-6 text-sm text-muted-foreground">{t('ui:coverage.noItems')}</p>

  const steps = coverageOf(analysis.items)
  const current = currentStep(steps)
  const index = Math.max(0, steps.findIndex(({ step }) => step === ((state as { step?: Step } | null)?.step ?? current)))
  const shown = steps[index]
  return (
    <div className="max-w-3xl space-y-6 pb-6">
      <CoverageSteps projectId={projectId} steps={steps} risk={highestRisk(analysis.items)} selected={shown.step} onSelect={select} />
      <CoverageFindings projectId={projectId} coverage={shown} number={index + 1} next={shown.step === current && shown.status === 'OPEN'} />
    </div>
  )
}
