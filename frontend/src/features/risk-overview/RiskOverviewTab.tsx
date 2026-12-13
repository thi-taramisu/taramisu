import { useState } from 'react'
import { useTranslation } from 'react-i18next'
import { useParams } from 'react-router-dom'
import { useProjectRisks, useProjectTree } from '../../api/queries/items'
import { RiskList } from './RiskList'
import { RiskSummary } from './RiskSummary'
import { compareRisk, isTreatmentOpen, matchesFilter, rateThreat, type ItemRisks, type RatedThreat, type RiskFilter } from './riskOverview'

/** Risk Overview of the project page: the risk matrix with all threat scenarios and the list of them per item. */
export function RiskOverviewTab() {
  const { t } = useTranslation()
  const { projectId = '' } = useParams()
  const [filter, setFilter] = useState<RiskFilter | null>(null)
  const [openSelected, setOpenSelected] = useState(false)
  const tree = useProjectTree(projectId)
  const risks = useProjectRisks(projectId, tree.data?.map((item) => item.id) ?? [])

  if (tree.isError && !tree.data) return <p role="alert" className="text-sm text-destructive">{t('ui:loadElementsError')}</p>
  // Shown at once, so the counts do not change while the risks arrive.
  if (!tree.data || risks.isPending) return <output className="text-sm text-muted-foreground">{t('ui:loadingRisks')}</output>

  const items = tree.data.map((node): ItemRisks => {
    const rated: RatedThreat[] = []
    const notRated: ItemRisks['notRated'] = []
    for (const { threat, risks: threatRisks, treatment } of risks.byItem.get(node.id) ?? []) {
      const row = rateThreat(threat, threatRisks, treatment)
      if (row) rated.push(row)
      else notRated.push(threat)
    }
    return { item: { id: node.id, code: node.code ?? '', name: node.name }, rated: rated.toSorted(compareRisk), notRated }
  })
  const all = items.flatMap((item) => item.rated)
  const notRated = items.reduce((sum, item) => sum + item.notRated.length, 0)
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
      {risks.isError && <p role="alert" className="text-sm text-destructive">{t('ui:assetPage.someRisksLoadError')}</p>}
      {shown.length > 0 ? (
        <>
          <RiskSummary
            threats={counted}
            notRated={notRated}
            filter={active}
            onFilter={setFilter}
            open={open.length}
            openOnly={openOnly}
            onOpenOnly={setOpenSelected}
          />
          <RiskList projectId={projectId} items={shown} />
        </>
      ) : (
        !risks.isError && <p className="rounded-lg border border-dashed p-6 text-sm text-muted-foreground">{t('ui:noRisks')}</p>
      )}
    </div>
  )
}
