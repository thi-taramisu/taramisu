/**
 * The steps the coverage of a project is shown in, with the same names and colours in the project list and on the project
 * page. A rating belongs to the step that adds what it rates: the impact to the damage scenarios, the feasibility to the attack paths.
 */
export const STAGES = [
  { key: 'items', label: 'entityGroups.items', color: 'text-primary/95' },
  { key: 'assets', label: 'entityGroups.assets', color: 'text-primary/84' },
  { key: 'damages', label: 'ui:damage', color: 'text-primary/73' },
  { key: 'threats', label: 'ui:threats', color: 'text-primary/62' },
  { key: 'paths', label: 'entityGroups.attack-paths', color: 'text-primary/51' },
] as const

/** The treatment follows the stages; the project list does not count it. */
export type Step = (typeof STAGES)[number]['key'] | 'treatment'

export const stepLabel = (step: Step) => STAGES.find(({ key }) => key === step)?.label ?? 'navigation.tabs.treatment'
