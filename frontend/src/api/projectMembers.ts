import type { ApiClient } from './client'
import { unwrap } from './unwrap'
import type { components } from './schema'

export type Member = components['schemas']['ProjectMember']
export type NewMember = components['schemas']['CreateProjectMemberInputBody']
export function memberLabel(member: Member, t: import('i18next').TFunction) {
  if (member.directory_status === 'deleted') {
    return member.type === 'group' ? t('ui:memberGroup') : t('ui:memberUserAccount')
  }
  const name = member.email || member.name || member.user_id || member.group_id || member.id
  return member.type === 'group' ? t('ui:memberGroupName', { name }) : name
}

const collection = '/api/v1/projects/{id}/members'
const assignment = '/api/v1/projects/{id}/members/{member_id}'

export function projectMembers(client: ApiClient, id: string) {
  const params = { path: { id } }
  const memberParams = (member: Member) => ({
    path: { id, member_id: member.id },
    header: { 'If-Match': `"${member.version}"` },
  })
  return {
    currentUser: () => unwrap(client.GET('/api/v1/me')),
    list: async () => await unwrap(client.GET(collection, { params })) ?? [],
    add: (body: NewMember) => unwrap(client.POST(collection, { params, body })),
    update: (member: Member, role: Member['role']) =>
      unwrap(client.PATCH(assignment, { params: memberParams(member), body: { role } })),
    remove: (member: Member) => unwrap(client.DELETE(assignment, { params: memberParams(member) })),
  }
}

export async function listAssignableGroups(client: ApiClient) {
  return await unwrap(client.GET('/api/v1/groups')) ?? []
}
