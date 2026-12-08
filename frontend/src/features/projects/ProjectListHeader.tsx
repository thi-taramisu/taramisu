import { useActionToast } from '@/components/toast/useActionToast'
import { useRef } from 'react'
import { Plus, Upload } from 'lucide-react'
import { useTranslation } from 'react-i18next'
import { useImportProject } from '@/api/queries/projects'
import { Button } from '@/components/ui/button'

export function ProjectListHeader({
  onCreate,
  onImported,
}: {
  onCreate: (button: HTMLButtonElement) => void
  onImported: () => void
}) {
  const { t } = useTranslation()
  const notify = useActionToast()
  const fileInput = useRef<HTMLInputElement>(null)
  const importProject = useImportProject()
  return (
    <div className="flex flex-wrap items-center justify-between gap-2">
      <h1 className="text-3xl font-semibold tracking-tight">{t('navigation.allProjects')}</h1>
      <div className="flex flex-wrap gap-2">
        <input
          hidden
          ref={fileInput}
          type="file"
          accept=".json,application/json"
          aria-label={t('workspace.import')}
          onChange={(event) => {
            const file = event.target.files?.[0]
            event.target.value = ''
            if (file)
              importProject.mutate(file, {
                onSuccess: () => {
                  notify({ tone: 'success', title: t('feedback.projectImported', { name: file.name }) })
                  onImported()
                },
                onError: () => notify({ tone: 'error', title: t('workspace.importError'), description: t('feedback.importRetry') }),
              })
          }}
        />
        <Button variant="outline" disabled={importProject.isPending} onClick={() => fileInput.current?.click()}>
          <Upload />
          {t(importProject.isPending ? 'workspace.importing' : 'workspace.import')}
        </Button>
        <Button onClick={(event) => onCreate(event.currentTarget)}>
          <Plus />
          {t('navigation.createProject')}
        </Button>
      </div>
    </div>
  )
}
