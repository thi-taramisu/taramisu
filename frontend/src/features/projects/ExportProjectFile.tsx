import { Download, LoaderCircle } from 'lucide-react'
import { useTranslation } from 'react-i18next'
import { useApi } from '@/api/ApiProvider'
import { ApiError } from '@/api/errors'
import type { Project } from '@/api/models/project'
import { useSessionMutation } from '@/api/queries/session'
import { Button } from '@/components/ui/button'

export function ExportProjectFile({ project }: { project: Project }) {
  const { t } = useTranslation()
  const { client } = useApi()
  const exportFile = useSessionMutation({
    mutationFn: async () => {
      const result = await client.GET('/api/v1/projects/{id}/export', {
        params: { path: { id: project.id } }, parseAs: 'blob',
      })
      if (!result.data || !result.response.ok) throw new ApiError(result.response.status, result.response.statusText)
      return result.data
    },
  })
  function download() {
    exportFile.mutate(undefined, {
      onSuccess(blob) {
        const url = URL.createObjectURL(blob)
        const anchor = document.createElement('a')
        anchor.href = url
        anchor.download = project.name.replace(/[\\/:*?"<>|]/g, '_') + '.json'
        document.body.append(anchor)
        anchor.click()
        anchor.remove()
        window.setTimeout(() => URL.revokeObjectURL(url), 1000)
      },
    })
  }
  const accessDenied = exportFile.error instanceof ApiError && [403, 404].includes(exportFile.error.status)
  return (
    <section aria-labelledby="project-backup" className="grid gap-3">
      <h2 id="project-backup" className="text-base font-semibold">{t('ui:projectBackup')}</h2>
      <div className="flex flex-wrap items-center justify-between gap-4 rounded-lg border p-4">
        <p className="min-w-0 flex-[1_1_16rem] text-sm text-muted-foreground">{t('ui:projectBackupDescription')}</p>
        <Button variant="outline" disabled={exportFile.isPending} onClick={download}>
          {exportFile.isPending ? <LoaderCircle className="motion-safe:animate-spin" /> : <Download />}
          {exportFile.isPending ? t('ui:exportingProject') : t('ui:exportProject')}
        </Button>
        {exportFile.isError && <p role="alert" className="basis-full text-sm text-destructive">
          {accessDenied ? t('ui:backupAccessDenied') : t('ui:backupFailed')}
        </p>}
      </div>
    </section>
  )
}
