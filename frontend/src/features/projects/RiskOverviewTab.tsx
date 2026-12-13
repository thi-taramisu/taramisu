import { useTranslation } from 'react-i18next'
import { Link, useParams } from 'react-router-dom'
import { useProjectTree } from '../../api/queries/items'
import { ItemRiskTable } from '../items/ItemRiskTable'
import { entityPath, entityTitle } from '../workspace/entities'

/** Risk Overview of the project page: the risk table of each item, one below the other. */
export function RiskOverviewTab() {
  const { t } = useTranslation()
  const { projectId = '' } = useParams()
  const { data: items, isError } = useProjectTree(projectId)

  if (!items) {
    return isError ? (
      <p role="alert" className="text-sm text-destructive">{t('ui:loadElementsError')}</p>
    ) : (
      <output className="text-sm text-muted-foreground">{t('ui:loading')}</output>
    )
  }
  if (items.length === 0) {
    return <p className="rounded-lg border border-dashed p-6 text-sm text-muted-foreground">{t('ui:noElements')}</p>
  }

  return (
    <div className="space-y-8">
      <p className="text-sm text-muted-foreground">{t('ui:risksDescription')}</p>
      {items.map((item) => (
        <section key={item.id} className="space-y-3">
          <h2 className="text-base font-semibold">
            <Link to={entityPath(projectId, 'items', item.id)} className="hover:underline">{entityTitle(item)}</Link>
          </h2>
          <ItemRiskTable projectId={projectId} itemId={item.id} label={entityTitle(item)} />
        </section>
      ))}
    </div>
  )
}
