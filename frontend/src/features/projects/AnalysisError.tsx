import { useTranslation } from 'react-i18next'
import { Button } from '@/components/ui/button'
import type { useProjectAnalysis, useProjectTree } from '../../api/queries/items'

interface AnalysisErrorProps {
  message: string
  tree: ReturnType<typeof useProjectTree>
  analysis: ReturnType<typeof useProjectAnalysis>
}

/** Says that the tabs of the project page miss data and loads it again. */
export function AnalysisError({ message, tree, analysis }: AnalysisErrorProps) {
  const { t } = useTranslation()
  // The tree too, as an item that was deleted meanwhile would fail again.
  const retry = () => { void tree.refetch().then(analysis.retry) }
  return (
    <div className="flex flex-wrap items-center gap-2">
      <p role="alert" className="text-sm text-destructive">{message}</p>
      <Button type="button" variant="outline" size="sm" disabled={tree.isFetching || analysis.isFetching} onClick={retry}>{t('ui:retry')}</Button>
    </div>
  )
}
