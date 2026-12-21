import { showToast } from '@/components/toast/showToast'
import { ListSkeleton } from '@/components/loading/ContentSkeletons'
import { useState } from 'react'
import { Navigate, useOutletContext, useParams } from 'react-router-dom'
import { useTranslation } from 'react-i18next'
import { CircleX } from 'lucide-react'
import { useProjectMembers } from '@/api/queries/projectMembers'
import { memberLabel, type Member } from '@/api/projectMembers'
import { useProject } from '@/api/queries/projects'
import { Badge } from '@/components/ui/badge'
import { ApiError, isNotFound } from '@/api/errors'
import { Button } from '@/components/ui/button'
import { NativeSelect, NativeSelectOption } from '@/components/ui/native-select'
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from '@/components/ui/table'
import { PROJECT_ROLES, type ProjectMemberRole } from './roles'
import { AddMemberDialog } from './AddMemberDialog'
import { RemoveMemberDialog } from './RemoveMemberDialog'

const statusLabels = {
  deleted: 'ui:memberDeleted',
  deactivated: 'ui:memberDeactivated',
  unassignable: 'ui:memberUnassignable',
} as const

export interface MembershipAccessCheck {
  checkingRemoval: boolean
  setCheckingRemoval: (checking: boolean) => void
}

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
  const project = useProject(projectId)
  return (
    <section className="space-y-4">
      <h1 className="text-lg font-semibold">{t('navigation.members')}</h1>
      {project.isPending ? <ListSkeleton label={t('ui:loadingProject')} />
        : <>
          {project.isError && <LoadError message={project.error.message || t('ui:theProjectCouldNotBeLoaded')} retry={() => void project.refetch()} />}
          {project.data && !accessDenied(project.error) && <MemberList key={projectId} projectId={projectId} owner={!project.isError && project.data.role === 'OWNER'} />}
        </>}
    </section>
  )
}

function MemberList({ projectId, owner }: { projectId: string; owner: boolean }) {
  const { t } = useTranslation()
  const { checkingRemoval, setCheckingRemoval } = useOutletContext<MembershipAccessCheck>()
  const { hasProjectAccess, add, write, list, identity, userId, savedRefreshError } = useProjectMembers(projectId)
  const [memberToRemove, setMemberToRemove] = useState<Member | null>(null)
  function removeMember(member: Member) {
    setMemberToRemove(null)
    if (!userId || member.user_id !== userId) {
      write.mutate({ member }, {
        onSuccess: () => showToast({ tone: 'success', title: t('feedback.memberRemoved', { name: memberLabel(member, t) }) }),
      })
      return
    }
    setCheckingRemoval(true)
    write.mutate({ member }, {
      onError: () => setCheckingRemoval(false),
      onSuccess: () => {
        showToast({ tone: 'success', title: t('feedback.memberRemoved', { name: memberLabel(member, t) }) })
        if (hasProjectAccess()) setCheckingRemoval(false)
      },
    })
  }
  const loadError = list.isError && <>
    {list.error === savedRefreshError && <output>{t('ui:membersChangeSaved')}</output>}
    <LoadError message={list.error.message || t('ui:membersLoadError')} retry={() => void list.refetch()} />
  </>
  if (checkingRemoval && isNotFound(list.error)) return <Navigate to="/projects" replace />
  if (list.isPending) return <ListSkeleton label={t('ui:loading')} />
  if (!list.data || accessDenied(list.error)) return loadError
  const members = list.data
  // When names repeat, identify every row by its unique assignment ID. A display name
  // can itself contain a parenthesized ID, so mixing raw and suffixed labels is ambiguous.
  const showAssignmentIds = new Set(members.map((member) => memberLabel(member, t))).size < members.length
  function assignmentLabel(member: Member) {
    const label = memberLabel(member, t)
    return showAssignmentIds ? `${label} (${member.id})` : label
  }
  const busy = add.isPending || write.isPending || list.isError
  return (
    <div className="space-y-4">
      {loadError}
      {!owner && !userId && identity.isError && <div role="alert">
        {t('ui:memberIdentityUnavailable')} <Button variant="outline" onClick={() => void identity.refetch()}>{t('ui:retry')}</Button>
      </div>}
      {write.isError && <p role="alert">{write.error.message || t('ui:theChangeCouldNotBeSavedPleaseTryAgain')}</p>}
      {owner && <AddMemberDialog disabled={busy} add={add} onSubmit={write.reset} />}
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
              <TableCell className="font-medium">
                <span className="inline-flex flex-wrap items-center gap-2">
                  <span>{assignmentLabel(member)}</span>
                  {member.directory_status && (
                    <Badge variant={member.directory_status === 'deleted' ? 'destructive' : 'secondary'}>
                      {t(statusLabels[member.directory_status])}
                    </Badge>
                  )}
                </span>
              </TableCell>
              <TableCell>
                <NativeSelect
                  aria-label={t('ui:memberRole', { email: assignmentLabel(member) })}
                  value={member.role}
                  disabled={!owner || busy || isLastOwner(member, members)}
                  onChange={(event) => {
                    const role = event.currentTarget.value as ProjectMemberRole
                    write.mutate({ member, role }, {
                      onSuccess: () => showToast({ tone: 'success', title: t('feedback.memberRoleChanged', { name: memberLabel(member, t) }) }),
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
      <RemoveMemberDialog label={memberToRemove ? assignmentLabel(memberToRemove) : ''} member={memberToRemove} onCancel={() => setMemberToRemove(null)} onConfirm={removeMember} />
    </div>
  )
}
