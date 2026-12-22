import type { ScopeType } from '../../api/models/item'

// Choices of the item fields that are free text or an enum in the backend, shared by the create dialog and the Definition tab.

export const SCOPE_TYPES: { value: ScopeType; label: string; hint: string; reference: string; example: string }[] = [
  { value: 'ITEM', label: 'ui:itemScope', hint: 'ui:itemScopeHint', reference: 'WP-09-01', example: 'ui:scopeExampleItem' },
  { value: 'COMPONENT', label: 'ui:componentScope', hint: 'ui:componentScopeHint', reference: 'WP-10-01', example: 'ui:scopeExampleComponent' },
]

/** The backend stores the phase as free text (15.1); the UI offers these values. */
export const LIFECYCLE_PHASES = [
  { value: 'Concept', label: 'ui:concept', hint: 'ui:conceptHint' },
  { value: 'Product development', label: 'ui:productDevelopment', hint: 'ui:productDevelopmentHint' },
  { value: 'Post-development', label: 'ui:postDevelopment', hint: 'ui:postDevelopmentHint' },
]
