import { useTranslation } from 'react-i18next'

import { useState, type FormEvent } from 'react'
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from '@/components/ui/dialog'
import { Button } from '@/components/ui/button'
import { Input } from '@/components/ui/input'
import { Label, RequiredFieldsHint } from '@/components/ui/label'

type CreateProjectDialogProps = {
  open: boolean
  onOpenChange: (open: boolean) => void
  onCreateProject: (name: string) => void | Promise<void>
  returnFocusTo?: HTMLButtonElement | null
}

export function CreateProjectDialog({
  open,
  onOpenChange,
  onCreateProject,
  returnFocusTo,
}: CreateProjectDialogProps) {
  const { t } = useTranslation()
  const [name, setName] = useState('')

  const [pending, setPending] = useState(false)
  const [failed, setFailed] = useState(false)

  function changeOpen(next: boolean) {
    if (pending) return
    if (!next) {
      setName('')
      setFailed(false)
    }
    onOpenChange(next)
  }

  async function handleSubmit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault()

    const trimmedName = name.trim()

    if (!trimmedName || pending) return

    setPending(true)
    setFailed(false)
    try {
      await onCreateProject(trimmedName)
      setName('')
      onOpenChange(false)
    } catch {
      setFailed(true)
    } finally {
      setPending(false)
    }
  }

  return (
    <Dialog open={open} onOpenChange={changeOpen}>
      <DialogContent
        onCloseAutoFocus={(event) => {
          if (returnFocusTo?.isConnected) {
            event.preventDefault()
            returnFocusTo.focus()
          }
        }}
      >
        <form onSubmit={handleSubmit} className="space-y-4">
          <DialogHeader>
            <DialogTitle>{t('navigation.createProject')}</DialogTitle>
            <DialogDescription>
              {t('ui:createProjectDescription')}
            </DialogDescription>
          </DialogHeader>

          <div className="space-y-2">
            <Label htmlFor="project-name" required>{t('ui:projectName')}</Label>
            <Input
              id="project-name"
              value={name}
              required
              readOnly={pending}
              onChange={(event) => {
                setName(event.target.value)
                setFailed(false)
              }}
              placeholder={t('ui:projectNamePlaceholder')}
              autoComplete="off"
            />
          </div>

          <RequiredFieldsHint />

          {failed && <p role="alert" className="text-sm text-destructive">{t('feedback.projectCreateFailed')}</p>}
          <DialogFooter>
            <Button
              type="button"
              variant="outline"
              disabled={pending}
              onClick={() => changeOpen(false)}
            >
              {t('ui:cancel')}
            </Button>

            <Button type="submit" disabled={!name.trim() || pending}>
              {pending ? t('ui:saving') : t('ui:create')}
            </Button>
          </DialogFooter>
        </form>
      </DialogContent>
    </Dialog>
  )
}
