import { useTranslation } from 'react-i18next'
import { useLocation, useNavigate, useParams } from 'react-router-dom'
import { useProjectAnalysis, useProjectTree } from '../../api/queries/items'
import { AnalysisError } from '../projects/AnalysisError'
import { coverageOf, currentStep, highestRisk, nextStep } from './coverage'
import { CoverageFindings } from './CoverageFindings'
import { CoverageSteps } from './CoverageSteps'
import type { Step } from '../projects/stages'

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
  if (analysis.isError || (tree.isError && !tree.data)) return <AnalysisError message={t('ui:loadElementsError')} tree={tree} analysis={analysis} />
  if (!tree.data) return <output className="text-sm text-muted-foreground">{t('ui:loading')}</output>

  // Filled in item by item: until all are loaded, a step shows the work found so far but never counts as done.
  const loaded = analysis.isPending ? { count: analysis.items.length, total: tree.data.length } : undefined
  const steps = coverageOf(analysis.items, tree.data.length)
  const current = currentStep(steps)
  const next = nextStep(steps)
  const index = Math.max(0, steps.findIndex(({ step }) => step === ((state as { step?: Step } | null)?.step ?? current)))
  const shown = steps[index]
  return (
    <div className="max-w-3xl space-y-6 pb-6">
      <CoverageSteps projectId={projectId} steps={steps} risk={highestRisk(analysis.items)} loaded={loaded} next={next} selected={shown.step} onSelect={select} />
      <CoverageFindings projectId={projectId} coverage={shown} next={next} severalItems={tree.data.length > 1} onSelect={select} />
    </div>
  )
}
