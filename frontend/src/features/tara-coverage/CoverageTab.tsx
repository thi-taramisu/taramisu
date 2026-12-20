import { useTranslation } from 'react-i18next'
import { useLocation, useNavigate, useParams } from 'react-router-dom'
import { useProjectAnalysis, useProjectItems, useProjectTree } from '../../api/queries/items'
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
  const items = useProjectItems(projectId)
  const tree = useProjectTree(projectId)
  // The steps are there with the list of the items; the many requests of the analysis wait for the tree next to them.
  const analysis = useProjectAnalysis(projectId, tree.isPending ? [] : items.data)

  const failed = analysis.isError && !analysis.isPending
  const treeFailed = tree.isError && !tree.data
  if ((items.isError && !items.data) || (failed && analysis.items.length === 0)) return <AnalysisError message={t('ui:loadElementsError')} tree={tree} analysis={analysis} />
  if (!items.data) return <output className="text-sm text-muted-foreground">{t('ui:loading')}</output>

  // Filled in item by item: while some are missing, a step shows the work found so far but never counts as done.
  const total = items.data.length
  const loaded = analysis.items.length < total ? { count: analysis.items.length, total } : undefined
  const steps = coverageOf(analysis.items, total, failed ? 'UNKNOWN' : 'LOADING')
  const current = currentStep(steps)
  const next = nextStep(steps)
  const index = Math.max(0, steps.findIndex(({ step }) => step === ((state as { step?: Step } | null)?.step ?? current)))
  const shown = steps[index]
  return (
    <div className="max-w-3xl space-y-6 pb-6">
      {/* The sidebar leaves it to the project page to report that the tree failed. */}
      {(failed || treeFailed) && <AnalysisError message={t(treeFailed ? 'ui:loadElementsError' : 'ui:coverage.someItemsError')} tree={tree} analysis={analysis} />}
      <CoverageSteps projectId={projectId} steps={steps} risk={highestRisk(analysis.items)} loaded={loaded} next={next} selected={shown.step} onSelect={select} />
      <CoverageFindings projectId={projectId} coverage={shown} next={next} severalItems={total > 1} onSelect={select} />
    </div>
  )
}
