import { Plus } from 'lucide-react'
import { useTranslation } from 'react-i18next'
import { ImportProjectDialog } from './ImportProjectDialog'
import { Button } from '@/components/ui/button'

export function ProjectListHeader({
  onCreate,
  canImport,
}: {
  onCreate: (button: HTMLButtonElement) => void
  canImport: boolean
}) {
  const { t } = useTranslation()
  return (
    <>
      <div className="flex flex-wrap items-center justify-between gap-2">
        <h1 className="text-3xl font-semibold tracking-tight">{t('navigation.allProjects')}</h1>
        <div className="flex flex-wrap gap-2">
          {canImport && <ImportProjectDialog />}
          <Button onClick={(event) => onCreate(event.currentTarget)}>
            <Plus />
            {t('navigation.createProject')}
          </Button>
        </div>
      </div>
    </>
  )
}
