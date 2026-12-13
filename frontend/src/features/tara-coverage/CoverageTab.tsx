import { useState } from 'react'
import { useTranslation } from 'react-i18next'
import { useParams } from 'react-router-dom'
import { useProjectAnalysis } from '../../api/queries/coverage'
import { useProjectTree } from '../../api/queries/items'
import { coverageOf, currentStep, type Step } from './coverage'
import { CoverageFindings } from './CoverageFindings'
import { CoverageSteps } from './CoverageSteps'

/** Coverage of the project page: how far each step of the TARA is, and what the selected step is still missing. */
export function CoverageTab() {
  const { t } = useTranslation()
  const { projectId = '' } = useParams()
  const [selected, setSelected] = useState<Step | null>(null)
  const tree = useProjectTree(projectId)
  const { data, isError } = useProjectAnalysis(projectId, tree.data)

  if ((isError || tree.isError) && !data) return <p role="alert" className="text-sm text-destructive">{t('ui:loadElementsError')}</p>
  if (!data) return <output className="text-sm text-muted-foreground">{t('ui:loading')}</output>
  if (data.length === 0) return <p className="max-w-3xl rounded-lg border border-dashed p-6 text-sm text-muted-foreground">{t('ui:coverage.noItems')}</p>

  const steps = coverageOf(data)
  const shown = selected ?? currentStep(steps)
  return (
    <div className="max-w-3xl space-y-6 pb-6">
      <CoverageSteps steps={steps} selected={shown} onSelect={setSelected} />
      <CoverageFindings projectId={projectId} coverage={steps.find(({ step }) => step === shown)!} />
    </div>
  )
}
