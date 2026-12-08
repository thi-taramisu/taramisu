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
import { Label } from '@/components/ui/label'
import { ProjectImageInput } from '@/features/project-settings/ProjectImageInput'

type CreateProjectDialogProps = {
  open: boolean
  onOpenChange: (open: boolean) => void
  onCreateProject: (name: string, image?: File) => Promise<unknown> | void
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

  async function handleSubmit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault()

    const trimmedName = name.trim()

    if (!trimmedName || pending) return

    const imageInput = event.currentTarget.elements.namedItem('image') as HTMLInputElement | null
    const image = imageInput?.files?.[0]
    setPending(true)
    setFailed(false)
    try {
      await (image ? onCreateProject(trimmedName, image) : onCreateProject(trimmedName))
      setName('')
      onOpenChange(false)
    } catch {
      // Keep the entered name and selected file for a retry.
      setFailed(true)
    } finally {
      setPending(false)
    }
  }

  function changeOpen(next: boolean) {
    if (pending) return
    if (!next) setFailed(false)
    onOpenChange(next)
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
            <Label htmlFor="project-name">{t('ui:projectName')}</Label>
            <Input
              id="project-name"
              value={name}
              onChange={(event) => setName(event.target.value)}
              placeholder={t('ui:projectNamePlaceholder')}
              autoComplete="off"
            />
          </div>

          <ProjectImageInput defaultValue={null} />
          <p className="text-xs text-muted-foreground">{t('ui:optionalUploadAPNGJPEGOrWebPUpTo5MBOrUseAnAutomaticallyGeneratedImage')}</p>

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
              {t('ui:create')}
            </Button>
          </DialogFooter>
        </form>
      </DialogContent>
    </Dialog>
  )
}
