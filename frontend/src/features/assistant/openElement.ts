import { matchPath } from 'react-router-dom'
import { isBackendId, type AssistantOpenElement } from '../../api/queries/assistant'
import type { EntityType } from '../../api/models/tree'

// The element types the assistant has read tools for, by their URL segment. Threat scenarios and attack paths
// follow with their tools.
const ELEMENT_TYPES: Partial<Record<EntityType, AssistantOpenElement['type']>> = {
  items: 'item_definition',
  assets: 'asset',
  'damage-scenarios': 'damage_scenario',
}

/**
 * The element a workspace URL `/projects/:projectId/:type/:entityId` opens, if the assistant can read it (#517): an
 * element of the backend whose type has read tools.
 */
export function openElementAt(pathname: string): AssistantOpenElement | undefined {
  const params = matchPath('/projects/:projectId/:type/:entityId/*', pathname)?.params
  const type = params && ELEMENT_TYPES[params.type as EntityType]
  return type && params.entityId && isBackendId(params.entityId) ? { type, id: params.entityId } : undefined
}
