import { useState } from 'react'
import { FileUp, LoaderCircle } from 'lucide-react'
import { useTranslation } from 'react-i18next'
import { Button } from '@/components/ui/button'
import { Label } from '@/components/ui/label'
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle, DialogTrigger } from '@/components/ui/dialog'
import { importError, useImportProject } from './useImportProject'

export function ImportProjectDialog() {
  const { t } = useTranslation()
  const [open, setOpen] = useState(false)
  const [file, setFile] = useState<File | null>(null)
  const upload = useImportProject()

  const errorKey = importError(upload.error)
  const invalidFile = upload.isError && ['ui:invalidProjectFile', 'ui:invalidProjectField', 'ui:unsupportedProjectVersion', 'ui:projectFileTooLarge'].includes(errorKey)

  function changeOpen(next: boolean) {
    if (upload.isPending) return
    setOpen(next)
    setFile(null)
    upload.reset()
  }

  return (
    <Dialog open={open} onOpenChange={changeOpen}>
      <DialogTrigger asChild>
        <Button variant="outline"><FileUp aria-hidden="true" />{t('ui:importProject')}</Button>
      </DialogTrigger>
      <DialogContent className="max-h-[calc(100dvh-2rem)] overflow-y-auto" showCloseButton={!upload.isPending}>
        <DialogHeader>
          <DialogTitle>{t('ui:importProject')}</DialogTitle>
          <DialogDescription>{t('ui:importProjectDescription')}</DialogDescription>
        </DialogHeader>
        <form className="grid gap-5" onSubmit={(event) => {
          event.preventDefault()
          if (file && !upload.isPending) upload.mutate(file)
        }}>
          <div className="grid min-w-0 gap-2">
            <Label htmlFor="project-file" required>{t('ui:projectFile')}</Label>
            <input aria-label={t('ui:projectFile')} className="peer sr-only" id="project-file" type="file" accept=".json,application/json" required
              aria-invalid={invalidFile || undefined}
              aria-describedby={upload.isError ? 'project-file-hint project-file-error' : 'project-file-hint'} disabled={upload.isPending}
              onChange={(event) => {
                setFile(event.currentTarget.files?.[0] ?? null)
                upload.reset()
              }} />
            <label htmlFor="project-file" className="flex min-w-0 cursor-pointer flex-wrap items-center gap-2 rounded-md border p-2 peer-focus-visible:ring-2 peer-focus-visible:ring-ring peer-disabled:opacity-50">
              <span className="rounded bg-muted px-2 py-1 text-sm font-medium">{t('ui:chooseProjectFile')}</span>
              {file && <span className="min-w-0 flex-1 wrap-anywhere text-sm">{file.name}</span>}
            </label>
            <p id="project-file-hint" className="text-xs text-muted-foreground">{t('ui:projectFileHint')}</p>
            {upload.isError && <p id="project-file-error" role="alert" className="wrap-anywhere text-sm text-destructive">{t(errorKey, { field: upload.error.message })}</p>}
          </div>
          <output className="sr-only">{upload.isPending && t('ui:importingProject')}</output>
          <DialogFooter>
            <Button type="button" variant="outline" disabled={upload.isPending} onClick={() => changeOpen(false)}>{t('ui:cancel')}</Button>
            <Button type="submit" disabled={!file} aria-disabled={upload.isPending || undefined} aria-busy={upload.isPending}>
              {upload.isPending && <LoaderCircle aria-hidden="true" className="motion-safe:animate-spin" />}
              {upload.isPending ? t('ui:importingProject') : t('ui:importProject')}
            </Button>
          </DialogFooter>
        </form>
      </DialogContent>
    </Dialog>
  )
}
