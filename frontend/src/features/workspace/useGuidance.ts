import { matchPath, useLocation } from 'react-router-dom'
import { useState } from 'react'
import type { EntityType } from '../../api/models/tree'

const elements: Record<EntityType, string> = {
  items: 'item',
  assets: 'asset',
  'damage-scenarios': 'damage-scenario',
  'threat-scenarios': 'threat-scenario',
  'attack-paths': 'attack-path',
}

export function useGuidance() {
  const location = useLocation()
  const [focus, setFocus] = useState<{ location: typeof location; field?: string }>()
  const page = matchPath('/projects/:projectId/:type/:entityId/*', location.pathname)?.params
  const tab = page?.['*']
  const element = page && elements[page.type as EntityType]
  const topic = tab === 'impact' ? 'impact-rating'
    : tab === 'rating' ? 'attack-feasibility'
    : tab === 'risks' ? 'risk' : element
  // Keep the last field while reading the sidebar, including when opening it as a dialog.
  const field = focus?.location === location ? focus.field : undefined
  return {
    topic,
    field,
    onFocusCapture(target: HTMLElement) {
      const next = target.closest<HTMLElement>('[data-guidance]')?.dataset.guidance
      if (next !== field) setFocus({ location, field: next })
    },
  }
}
