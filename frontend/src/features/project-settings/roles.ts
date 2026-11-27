import type { Member } from '@/api/services/projectMembers'

export type ProjectRole = Member['role']

export const PROJECT_ROLES: { value: ProjectRole; label: string }[] = [
  { value: 'OWNER', label: 'ui:owner' },
  { value: 'EDITOR', label: 'ui:editor' },
  { value: 'VIEWER', label: 'ui:viewer' },
]

/** New members start with the fewest rights. */
export const DEFAULT_PROJECT_ROLE: ProjectRole = 'VIEWER'
