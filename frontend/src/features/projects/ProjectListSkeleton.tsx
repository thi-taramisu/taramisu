import { useTranslation } from 'react-i18next'
import { LoadingState } from '@/components/loading/LoadingState'
import { Skeleton } from '@/components/ui/skeleton'

export function ProjectListSkeleton() {
  const { t } = useTranslation()
  return (
    <LoadingState label={t('ui:loadingProjects')}>
      <div className="space-y-3">
        {[0, 1, 2].map((row) => (
          <div key={row} className="flex items-center gap-4 rounded-lg border p-4">
            <Skeleton className="size-14 shrink-0" />
            <div className="grid min-w-0 flex-1 gap-2">
              <Skeleton className="h-4 w-2/3 max-w-56" />
              <Skeleton className="h-3 w-1/2 max-w-72" />
            </div>
          </div>
        ))}
      </div>
    </LoadingState>
  )
}
