import type { TFunction } from 'i18next'
import type { CiaProperty } from '../../api/models/asset'

export const CIA_PROPERTIES: { value: CiaProperty; label: string; hint: string; example: string }[] = [
  { value: 'C', label: 'ui:confidentiality', hint: 'ui:assetPage.confidentialityHint', example: 'ui:assetPage.confidentialityExample' },
  { value: 'I', label: 'ui:integrity', hint: 'ui:assetPage.integrityHint', example: 'ui:assetPage.integrityExample' },
  { value: 'A', label: 'ui:availability', hint: 'ui:assetPage.availabilityHint', example: 'ui:assetPage.availabilityExample' },
]

/** The question mark after the hint of a property card, in the create dialog and on the Definition tab. */
export function propertyExample(t: TFunction, label: string, example: string) {
  return { label: t('ui:assetPage.propertyExampleLabel', { property: t(label) }), title: t('ui:assetPage.propertyExampleTitle'), content: t(example) }
}
