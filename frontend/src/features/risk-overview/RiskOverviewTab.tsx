import { useState } from 'react'
import { useTranslation } from 'react-i18next'
import { useParams } from 'react-router-dom'
import { useProjectAnalysis, useProjectTree } from '../../api/queries/items'
import { AnalysisError } from '../projects/AnalysisError'
import { EmptyProject } from '../projects/EmptyProject'
import { RiskList } from './RiskList'
import { RiskSummary } from './RiskSummary'
import { isTreatmentOpen, itemRisks, matchesFilter, type RiskFilter } from './riskOverview'

/** Risk Overview of the project page: the risk matrix with all threat scenarios and the list of them per item. */
export function RiskOverviewTab() {
  const { t } = useTranslation()
  const { projectId = '' } = useParams()
  const [filter, setFilter] = useState<RiskFilter | null>(null)
  const [openSelected, setOpenSelected] = useState(false)
  const tree = useProjectTree(projectId)
  const analysis = useProjectAnalysis(projectId, tree.data)

  if (tree.isError && !tree.data) return <AnalysisError message={t('ui:loadElementsError')} tree={tree} analysis={analysis} />
  // Shown at once, so the counts do not change while the risks arrive.
  if (!tree.data || analysis.isPending) return <output className="text-sm text-muted-foreground">{t('ui:loadingRisks')}</output>

  if (tree.data.length === 0) return <div className="max-w-3xl rounded-lg border border-dashed"><EmptyProject /></div>

  const items = analysis.items.map(itemRisks)
  const all = items.flatMap((item) => item.rated)
  const open = all.filter(isTreatmentOpen)
  // A filter without threat scenarios, e.g. once the last open treatment is decided, would leave an empty list that nothing explains.
  const openOnly = openSelected && open.length > 0
  const counted = openOnly ? open : all
  const active = counted.some((threat) => matchesFilter(threat, filter)) ? filter : null
  const shown = items
    .map((item) => (active || openOnly
      ? { ...item, rated: item.rated.filter((threat) => counted.includes(threat) && matchesFilter(threat, active)), notRated: [] }
      : item))
    .filter((item) => item.rated.length + item.notRated.length > 0)

  return (
    <div className="max-w-3xl space-y-6 pb-6">
      {analysis.isError && <AnalysisError message={t('ui:assetPage.someRisksLoadError')} tree={tree} analysis={analysis} />}
      {shown.length > 0 ? (
        <>
          <RiskSummary
            threats={counted}
            filter={active}
            onFilter={setFilter}
            open={open.length}
            openOnly={openOnly}
            onOpenOnly={setOpenSelected}
          />
          <p className="text-sm text-muted-foreground">{t('ui:riskAssessment.basis')} {t('ui:riskAssessment.noResidual')}</p>
          <RiskList projectId={projectId} items={shown} />
        </>
      ) : (
        !analysis.isError && <p className="rounded-lg border border-dashed p-6 text-sm text-muted-foreground">{t('ui:noRisks')}</p>
      )}
    </div>
  )
}
