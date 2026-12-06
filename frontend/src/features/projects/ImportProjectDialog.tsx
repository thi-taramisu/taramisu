import { useState } from 'react'
import { FileUp, LoaderCircle } from 'lucide-react'
import { useTranslation } from 'react-i18next'
import { Button } from '@/components/ui/button'
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle, DialogTrigger } from '@/components/ui/dialog'
import { Input } from '@/components/ui/input'
import { Label } from '@/components/ui/label'
import { importError, useImportProject } from './useImportProject'

export function ImportProjectDialog() {
  const { t } = useTranslation()
  const [open, setOpen] = useState(false)
  const [file, setFile] = useState<File | null>(null)
  const upload = useImportProject()

  function changeOpen(next: boolean) {
    if (upload.isPending) return
    setOpen(next)
    setFile(null)
    upload.reset()
  }

  return (
    <Dialog open={open} onOpenChange={changeOpen}>
      <DialogTrigger asChild>
        <Button variant="outline"><FileUp />{t('ui:importProject')}</Button>
      </DialogTrigger>
      <DialogContent showCloseButton={!upload.isPending}>
        <DialogHeader>
          <DialogTitle>{t('ui:importProject')}</DialogTitle>
          <DialogDescription>{t('ui:importProjectDescription')}</DialogDescription>
        </DialogHeader>
        <form className="grid gap-5" onSubmit={(event) => {
          event.preventDefault()
          if (file && !upload.isPending) upload.mutate(file)
        }}>
          <div className="grid min-w-0 gap-2">
            <Label htmlFor="project-file">{t('ui:projectFile')}</Label>
            <Input id="project-file" type="file" accept=".json,application/json" required
              aria-describedby="project-file-hint" disabled={upload.isPending}
              onChange={(event) => {
                setFile(event.currentTarget.files?.[0] ?? null)
                upload.reset()
              }} />
            <p id="project-file-hint" className="text-xs text-muted-foreground">{t('ui:projectFileHint')}</p>
            {upload.isError && <p role="alert" className="text-sm text-destructive">{t(importError(upload.error), { field: upload.error.message })}</p>}
          </div>
          <DialogFooter>
            <Button type="button" variant="outline" disabled={upload.isPending} onClick={() => changeOpen(false)}>{t('ui:cancel')}</Button>
            <Button type="submit" disabled={!file || upload.isPending}>
              {upload.isPending && <LoaderCircle className="motion-safe:animate-spin" />}
              {upload.isPending ? t('ui:importingProject') : t('ui:importProject')}
            </Button>
          </DialogFooter>
        </form>
      </DialogContent>
    </Dialog>
  )
}
