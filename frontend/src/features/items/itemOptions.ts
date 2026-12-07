import type { ScopeType } from '../../api/models/item'

// Choices of the item fields that are free text or an enum in the backend, shared by the create dialog and the Definition tab.

export const SCOPE_TYPES: { value: ScopeType; label: string }[] = [
  { value: 'ITEM', label: 'ui:itemScope' },
  { value: 'COMPONENT', label: 'ui:componentScope' },
]

/** The backend stores the phase as free text (15.1); the UI offers these values. */
export const LIFECYCLE_PHASES = [
  { value: 'Concept', label: 'ui:concept' },
  { value: 'Product development', label: 'ui:productDevelopment' },
  { value: 'Post-development', label: 'ui:postDevelopment' },
]
