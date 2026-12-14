import type { Member } from '@/api/projectMembers'

export type ProjectMemberRole = Member['role']

export const PROJECT_ROLES: { value: ProjectMemberRole; label: string }[] = [
  { value: 'OWNER', label: 'ui:owner' },
  { value: 'EDITOR', label: 'ui:editor' },
  { value: 'VIEWER', label: 'ui:viewer' },
]

/** New members start with the fewest rights. */
export const DEFAULT_PROJECT_ROLE: ProjectMemberRole = 'VIEWER'
