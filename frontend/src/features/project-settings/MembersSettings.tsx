import { useState } from 'react'
import { Navigate, useOutletContext, useParams } from 'react-router-dom'
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query'
import { useTranslation } from 'react-i18next'
import { CircleX } from 'lucide-react'
import { useApi } from '@/api/ApiProvider'
import { memberLabel, projectMembers, type Member } from '@/api/projectMembers'
import { projectKeys, useProject } from '@/api/queries/projects'
import { ApiError, isNotFound, isUnauthorized } from '@/api/errors'
import { SignInPrompt } from '@/auth/SignInPrompt'
import { exampleProject } from '@/api/mocks/data/headlamp'
import { useAuth } from '@/auth/useAuth'
import { Button } from '@/components/ui/button'
import { NativeSelect, NativeSelectOption } from '@/components/ui/native-select'
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from '@/components/ui/table'
import { PROJECT_ROLES, type ProjectMemberRole } from './roles'
import { AddMemberDialog } from './AddMemberDialog'
import type { MembershipAccessCheck } from '@/pages/ProjectSettingsPage'
import { RemoveMemberDialog } from './RemoveMemberDialog'

function isLastOwner(member: Member, members: Member[]) {
  return member.type === 'user' && member.role === 'OWNER' &&
    members.filter((m) => m.type === 'user' && m.role === 'OWNER').length === 1
}

function LoadError({ message, retry }: { message: string; retry: () => void }) {
  const { t } = useTranslation()
  return <div role="alert">{message} <Button variant="outline" onClick={retry}>{t('ui:retry')}</Button></div>
}

function accessDenied(error: unknown) {
  return error instanceof ApiError && [401, 403, 404].includes(error.status)
}

export function MembersSettings() {
  const { t } = useTranslation()
  const { projectId = '' } = useParams()
  const { user } = useAuth()
  const project = useProject(projectId)
  return (
    <section className="space-y-4">
      <h1 className="text-lg font-semibold">{t('navigation.members')}</h1>
      {projectId === exampleProject.id ? <p>{t('ui:exampleMembersHint')}</p>
        : !user || isUnauthorized(project.error) ? <SignInPrompt>{t('ui:signInToSeeThisProject')}</SignInPrompt>
        : project.isPending ? <p>{t('ui:loadingProject')}</p>
        : <>
          {project.isError && <LoadError message={project.error.message || t('ui:theProjectCouldNotBeLoaded')} retry={() => void project.refetch()} />}
          {project.data && !accessDenied(project.error) && <MemberList key={JSON.stringify([user.sub, projectId])} projectId={projectId} owner={!project.isError && project.data.role === 'OWNER'} />}
        </>}
    </section>
  )
}

function MemberList({ projectId, owner }: { projectId: string; owner: boolean }) {
  const { t } = useTranslation()
  const { user } = useAuth()
  const { client } = useApi()
  const api = projectMembers(client, projectId)
  const cache = useQueryClient()
  const { checkingRemoval, setCheckingRemoval } = useOutletContext<MembershipAccessCheck>()
  const queryKey = ['project-members', user?.sub, projectId]
  const identity = useQuery({
    queryKey: ['membership-current-user', user?.sub],
    queryFn: api.currentUser,
    enabled: !!user && !user.id && !owner,
  })
  const userId = user?.id ?? identity.data?.id
  const list = useQuery({ queryKey, queryFn: api.list })
  const [memberToRemove, setMemberToRemove] = useState<Member | null>(null)
  const detailsKey = projectKeys.project(projectId)
  const [savedRefreshError, setSavedRefreshError] = useState<Error | null>(null)
  async function refresh() {
    await Promise.all([
      cache.invalidateQueries({ queryKey }),
      cache.invalidateQueries({ queryKey: detailsKey }),
      cache.invalidateQueries({ queryKey: projectKeys.list }),
    ])
    setSavedRefreshError(cache.getQueryState(queryKey)?.error ?? null)
  }
  const write = useMutation({
    mutationFn: (operation: () => Promise<unknown>) => operation(),
    onError: async (error) => {
      if (error instanceof ApiError && error.status === 412) await list.refetch()
    },
  })
  async function remove(member: Member) {
    await api.remove(member)
    setCheckingRemoval(true)
    await refresh()
    if (!cache.getQueryState(detailsKey)?.error && !cache.getQueryState(queryKey)?.error) setCheckingRemoval(false)
  }
  const loadError = list.isError && <>
    {list.error === savedRefreshError && <output>{t('ui:membersChangeSaved')}</output>}
    <LoadError message={list.error.message || t('ui:membersLoadError')} retry={() => void list.refetch()} />
  </>
  if (checkingRemoval && isNotFound(list.error)) return <Navigate to="/projects" replace />
  if (list.isPending) return <p>{t('ui:loading')}</p>
  if (!list.data || accessDenied(list.error)) return loadError
  const members = list.data
  // When names repeat, identify every row by its unique assignment ID. A display name
  // can itself contain a parenthesized ID, so mixing raw and suffixed labels is ambiguous.
  const showAssignmentIds = new Set(members.map((member) => memberLabel(member, t))).size < members.length
  function assignmentLabel(member: Member) {
    const label = memberLabel(member, t)
    return showAssignmentIds ? `${label} (${member.id})` : label
  }
  const busy = write.isPending || list.isError
  return (
    <div className="space-y-4">
      {loadError}
      {!owner && !userId && identity.isError && <div role="alert">
        {t('ui:memberIdentityUnavailable')} <Button variant="outline" onClick={() => void identity.refetch()}>{t('ui:retry')}</Button>
      </div>}
      {write.isError && <p role="alert">{write.error.message || t('ui:theChangeCouldNotBeSavedPleaseTryAgain')}</p>}
      {owner && <AddMemberDialog disabled={busy} onAdd={async (body) => { write.reset(); await api.add(body); await refresh() }} />}
      <Table>
        <TableHeader>
          <TableRow>
            <TableHead>{t('ui:member')}</TableHead>
            <TableHead>{t('ui:role')}</TableHead>
            <TableHead>{t('ui:added')}</TableHead>
            <TableHead>
              <span className="sr-only">{t('ui:actions')}</span>
            </TableHead>
          </TableRow>
        </TableHeader>
        <TableBody>
          {members.map((member) => (
            <TableRow key={member.id}>
              <TableCell className="font-medium">{assignmentLabel(member)}</TableCell>
              <TableCell>
                <NativeSelect
                  aria-label={t('ui:memberRole', { email: assignmentLabel(member) })}
                  value={member.role}
                  disabled={!owner || busy || isLastOwner(member, members)}
                  onChange={(event) => {
                    const role = event.currentTarget.value as ProjectMemberRole
                    write.mutate(async () => {
                      await api.update(member, role)
                      await refresh()
                    })
                  }}
                >
                  {PROJECT_ROLES.map(({ value, label }) => (
                    <NativeSelectOption key={value} value={value}>
                      {t(label)}
                    </NativeSelectOption>
                  ))}
                </NativeSelect>
              </TableCell>
              <TableCell>
                <time dateTime={member.assigned_at}>{member.assigned_at.slice(0, 10)}</time>
              </TableCell>
              <TableCell className="text-right">
                <Button
                  variant="ghost"
                  size="icon"
                  aria-label={t('ui:removeNamed', { name: assignmentLabel(member) })}
                  disabled={(!owner && (!userId || member.user_id !== userId)) || busy || isLastOwner(member, members)}
                  onClick={() => setMemberToRemove(member)}
                >
                  <CircleX aria-hidden="true" />
                </Button>
              </TableCell>
            </TableRow>
          ))}
        </TableBody>
      </Table>
      <p className="text-sm text-muted-foreground">{t('ui:ownerRequired')}</p>
      <RemoveMemberDialog label={memberToRemove ? assignmentLabel(memberToRemove) : ''} member={memberToRemove} onCancel={() => setMemberToRemove(null)} onConfirm={(member) => { setMemberToRemove(null); write.mutate(() => remove(member)) }} />
    </div>
  )
}
