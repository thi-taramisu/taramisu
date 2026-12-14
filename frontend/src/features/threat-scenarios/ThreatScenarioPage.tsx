import { useParams } from 'react-router-dom'
import { canShowElements } from '../../api/projectFeatures'
import { useThreatScenario, useThreatScenarioRelations } from '../../api/queries/items'
import { useProjectAccess } from '../../api/queries/projects'
import { EntityDataPage } from '../workspace/EntityDataPage'
import { DeleteThreatScenarioDialog } from './DeleteThreatScenarioDialog'

/** Threat scenario page: header from the threat scenario API, delete action, tabs as child routes. */
export function ThreatScenarioPage() {
  const { projectId = '', entityId = '' } = useParams()
  const scenario = useThreatScenario(projectId, entityId)
  const { canEdit } = useProjectAccess(projectId)
  // Projects without damage scenarios or attack paths show the Relations tab as a placeholder, without a count.
  const withLinks = canShowElements(projectId, 'damage-scenarios') && canShowElements(projectId, 'attack-paths')
  const relations = useThreatScenarioRelations(projectId, entityId, withLinks)

  return (
    <EntityDataPage
      type="threat-scenarios"
      projectId={projectId}
      entity={scenario}
      actions={canEdit && scenario.data && <DeleteThreatScenarioDialog projectId={projectId} scenario={scenario.data} />}
      tabCounts={withLinks && relations.data ? { relations: relations.data.damageScenarios.length + relations.data.attackPaths.length } : undefined}
    />
  )
}
