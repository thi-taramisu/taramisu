import type { ApiClient } from '../client'
import { ApiError } from '../errors'
import type { components } from '../schema'

export type Member = components['schemas']['ProjectMember']
export type NewMember = components['schemas']['CreateProjectMemberInputBody']
export function memberLabel(member: Member, t: import('i18next').TFunction) {
  const name = member.email || member.name || member.user_id || member.group_id || member.id
  return member.type === 'group' ? t('ui:memberGroupName', { name }) : name
}

async function result<T>(request: Promise<{ data?: T; error?: { detail?: string; title?: string }; response: Response }>) {
  const { data, error, response } = await request
  if (!response.ok) throw new ApiError(response.status, error?.detail || error?.title || response.statusText || 'Request failed.')
  return data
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
    currentUser: () => result(client.GET('/api/v1/me')),
    list: async () => await result(client.GET(collection, { params })) ?? [],
    groups: async () => await result(client.GET('/api/v1/groups')) ?? [],
    add: (body: NewMember) => result(client.POST(collection, { params, body })),
    update: (member: Member, role: Member['role']) =>
      result(client.PATCH(assignment, { params: memberParams(member), body: { role } })),
    remove: (member: Member) => result(client.DELETE(assignment, { params: memberParams(member) })),
  }
}
