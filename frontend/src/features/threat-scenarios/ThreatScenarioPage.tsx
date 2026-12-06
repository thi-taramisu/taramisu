import { useParams } from 'react-router-dom'
import { canShowElements } from '../../api/projectFeatures'
import { useThreatScenario, useThreatScenarioRelations } from '../../api/queries/items'
import { EntityDataPage } from '../workspace/EntityDataPage'

/** Threat scenario page: header from the threat scenario API, tabs as child routes. */
export function ThreatScenarioPage() {
  const { projectId = '', entityId = '' } = useParams()
  const scenario = useThreatScenario(projectId, entityId)
  const relations = useThreatScenarioRelations(projectId, entityId)
  // Projects without damage scenarios or attack paths show the Relations tab as a placeholder, without a count.
  const withLinks = canShowElements(projectId, 'damage-scenarios') && canShowElements(projectId, 'attack-paths')

  return (
    <EntityDataPage
      type="threat-scenarios"
      projectId={projectId}
      entity={scenario}
      tabCounts={withLinks && relations.data ? { relations: relations.data.damageScenarios.length + relations.data.attackPaths.length } : undefined}
    />
  )
}
