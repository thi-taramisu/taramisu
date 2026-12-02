import { useTranslation } from 'react-i18next'
import { type FormEvent, useState } from 'react'
import { Plus } from 'lucide-react'
import { Button } from '@/components/ui/button'
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
  DialogTrigger,
} from '@/components/ui/dialog'
import { Input } from '@/components/ui/input'
import { Label } from '@/components/ui/label'
import { NativeSelect, NativeSelectOption } from '@/components/ui/native-select'
import { useQuery, useMutation } from '@tanstack/react-query'
import { useApi } from '@/api/ApiProvider'
import { useAuth } from '@/auth/useAuth'
import { listAssignableGroups, type NewMember } from '@/api/projectMembers'
import type { ProjectMemberRole } from './roles'
import { DEFAULT_PROJECT_ROLE, PROJECT_ROLES } from './roles'

export function AddMemberDialog({ onAdd, disabled }: { onAdd: (member: NewMember) => Promise<unknown>; disabled: boolean }) {
  const { t } = useTranslation()
  const [open, setOpen] = useState(false)

  const [group, setGroup] = useState(false)
  const add = useMutation({ mutationFn: onAdd, onSuccess: () => setOpen(false) })
  const busy = disabled || add.isPending
  const { client } = useApi()
  const { user } = useAuth()
  const groups = useQuery({
    queryKey: ['assignable-groups', user?.sub],
    queryFn: () => listAssignableGroups(client),
    enabled: open && group,
  })

  const availableGroups = groups.isSuccess ? groups.data : []
  const canSubmit = !busy && (!group || availableGroups.length > 0)

  function handleSubmit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault()
    if (!canSubmit) return
    const form = new FormData(event.currentTarget)
    const identity = group ? { group_id: String(form.get('group')) } : { email: String(form.get('email')).trim() }
    add.mutate({ ...identity, role: form.get('role') as ProjectMemberRole })
  }

  return (
    <Dialog open={open} onOpenChange={(next) => { if (!add.isPending) { setOpen(next); add.reset(); setGroup(false) } }}>
      <DialogTrigger asChild>
        <Button disabled={disabled}>
          <Plus aria-hidden="true" />
          {t('ui:addMember')}
        </Button>
      </DialogTrigger>
      <DialogContent>
        <form onSubmit={handleSubmit} onChange={() => { if (add.isError) add.reset() }} className="grid gap-4">
          <DialogHeader>
            <DialogTitle>{t('ui:addMember')}</DialogTitle>
            <DialogDescription>{t('ui:memberIdentityHint')}</DialogDescription>
          </DialogHeader>
          <div className="grid gap-2">
            <Label><input type="checkbox" checked={group} onChange={(event) => setGroup(event.target.checked)} disabled={busy} />{t('ui:assignGroup')}</Label>
            {group ? <>
              <Label htmlFor="member-group">{t('ui:selectGroup')}</Label>
              <NativeSelect disabled={busy || !availableGroups.length} name="group" id="member-group" required defaultValue="">
                <option value="">{t('ui:selectGroup')}</option>
                {availableGroups.map((g) => <option key={g.group_id} value={g.group_id}>{g.name}</option>)}
              </NativeSelect>
              {groups.isPending && <p>{t('ui:loading')}</p>}
              {groups.isSuccess && groups.data.length === 0 && <p>{t('ui:noAssignableGroups')}</p>}
              {groups.isError && <div role="alert">
                {groups.error.message || t('ui:groupsLoadError')}
                <Button type="button" variant="outline" onClick={() => void groups.refetch()}>{t('ui:retry')}</Button>
              </div>}
            </> : <>
              <Label htmlFor="member-email">{t('ui:email')}</Label>
              <Input disabled={busy} id="member-email" name="email" type="email" required />
            </>}
          </div>
          <div className="grid gap-2">
            <Label htmlFor="member-role">{t('ui:role')}</Label>
            <NativeSelect disabled={busy} id="member-role" name="role" defaultValue={DEFAULT_PROJECT_ROLE} className="w-full">
              {PROJECT_ROLES.map(({ value, label }) => (
                <NativeSelectOption key={value} value={value}>
                  {t(label)}
                </NativeSelectOption>
              ))}
            </NativeSelect>
          </div>
          <DialogFooter>
            {add.isError && <p role="alert">{add.error.message || t('ui:theChangeCouldNotBeSavedPleaseTryAgain')}</p>}
            <Button disabled={!canSubmit} type="submit">{t('ui:save')}</Button>
          </DialogFooter>
        </form>
      </DialogContent>
    </Dialog>
  )
}
