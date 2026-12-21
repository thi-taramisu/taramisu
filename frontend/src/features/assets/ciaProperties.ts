import type { CiaProperty } from '../../api/models/asset'

export const CIA_PROPERTIES: { value: CiaProperty; label: string; hint: string }[] = [
  { value: 'C', label: 'ui:confidentiality', hint: 'ui:assetPage.confidentialityHint' },
  { value: 'I', label: 'ui:integrity', hint: 'ui:assetPage.integrityHint' },
  { value: 'A', label: 'ui:availability', hint: 'ui:assetPage.availabilityHint' },
]
