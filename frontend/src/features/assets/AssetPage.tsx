import { useParams } from 'react-router-dom'
import { hasScenarios } from '../../api/projectFeatures'
import { useAsset, useAssetRelations } from '../../api/queries/items'
import { useProjectAccess } from '../../api/queries/projects'
import { DeleteAssetDialog } from './DeleteAssetDialog'
import { EntityDataPage } from '../workspace/EntityDataPage'

/** Asset page: header from the asset API, delete action, tabs as child routes. */
export function AssetPage() {
  const { projectId = '', entityId = '' } = useParams()
  const asset = useAsset(projectId, entityId)
  const relations = useAssetRelations(projectId, entityId)
  const { canEdit } = useProjectAccess(projectId)

  return (
    <EntityDataPage
      type="assets"
      projectId={projectId}
      entity={asset}
      actions={canEdit && asset.data && <DeleteAssetDialog projectId={projectId} asset={asset.data} />}
      // Without the scenarios the Relations tab is a placeholder, so it shows no count.
      tabCounts={hasScenarios(projectId) && relations.data ? { relations: relations.data.damageScenarios.length + relations.data.threatScenarios.length } : undefined}
    />
  )
}
