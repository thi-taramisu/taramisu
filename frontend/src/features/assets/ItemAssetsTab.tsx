import { useTranslation } from 'react-i18next'
import { useParams } from 'react-router-dom'
import type { ItemAsset } from '../../api/models/asset'
import { hasAssetComponents, hasScenarios } from '../../api/projectFeatures'
import { useItemAssets } from '../../api/queries/items'
import { useProject } from '../../api/queries/projects'
import { CiaProperties, RiskBadge } from '../items/RiskBadge'
import { RelationSection } from '../relations/RelationSection'
import { RelationsQueryStatus } from '../relations/RelationsQueryStatus'
import { CreateAssetDialog } from './CreateAssetDialog'

/** Lists the assets owned by the current item in the shared relations layout. */
export function ItemAssetsTab() {
  const { t } = useTranslation()
  const { projectId = '', entityId = '' } = useParams()
  const assets = useItemAssets(projectId, entityId)
  const { data: project } = useProject(projectId)
  const withScenarios = hasScenarios(projectId)
  const withComponent = hasAssetComponents(projectId)

  if (!assets.data) return <RelationsQueryStatus query={assets} />

  return (
    <div className="space-y-4">
      <RelationsQueryStatus query={assets} />
      <p className="text-sm text-muted-foreground">{t('ui:assetsDescription')}</p>
      <RelationSection
        key={entityId}
        projectId={projectId}
        type="assets"
        direction="down"
        title={t('ui:relationAssetsTitle')}
        pluralLabel={t('ui:relationAssetsPlural')}
        elementLabel={t('entitiesInline.assets')}
        emptyText={t('ui:noAssets')}
        rows={assets.data.map((asset) => ({
          ...asset,
          details: (
            <div className="shrink-0 text-right">
              <p aria-hidden="true" className="text-xs text-muted-foreground">{t('ui:properties')}</p>
              <CiaProperties properties={asset.properties} />
            </div>
          ),
          summary: (withComponent || withScenarios) && (
            <AssetSummary asset={asset} withComponent={withComponent} withScenarios={withScenarios} />
          ),
        }))}
        renderCreateDialog={({ open, onOpenChange, returnFocusTo }) => (
          <CreateAssetDialog
            projectId={projectId}
            projectName={project?.name ?? ''}
            lockedItemId={entityId}
            open={open}
            onOpenChange={onOpenChange}
            returnFocusTo={returnFocusTo}
          />
        )}
      />
    </div>
  )
}

/** Preserves the component, linked scenario counts and highest related risk from the table. */
function AssetSummary({ asset, withComponent, withScenarios }: { asset: ItemAsset; withComponent: boolean; withScenarios: boolean }) {
  const { t } = useTranslation()
  return (
    <dl className="mt-1 flex flex-wrap items-center gap-x-4 gap-y-1 text-xs text-muted-foreground">
      {withComponent && asset.component && (
        <div className="flex flex-wrap gap-x-1">
          <dt>{t('ui:componentInterface')}</dt>
          <dd className="text-foreground">{asset.component}</dd>
        </div>
      )}
      {withScenarios && (
        <>
          <div className="flex items-center gap-1">
            <dt>{t('ui:relationDamageTitle')}</dt>
            <dd className="text-foreground tabular-nums">{asset.damageScenarios}</dd>
          </div>
          <div className="flex items-center gap-1">
            <dt>{t('ui:relationThreatsTitle')}</dt>
            <dd className="text-foreground tabular-nums">{asset.threatScenarios}</dd>
          </div>
          {asset.maxRisk !== null && (
            <div className="flex items-center gap-1">
              <dt>{t('ui:highestRisk')}</dt>
              <dd><RiskBadge value={asset.maxRisk} prefix="" /></dd>
            </div>
          )}
        </>
      )}
    </dl>
  )
}
