import { useTranslation } from 'react-i18next'
import { LoadingState } from '@/components/loading/LoadingState'
import { Skeleton } from '@/components/ui/skeleton'

export function ProjectListSkeleton({ layout }: { layout: 'list' | 'grid' | 'archive' }) {
  const { t } = useTranslation()

  return (
    <LoadingState label={t('ui:loadingProjects')}>
      {layout === 'grid' ? (
        <div className="grid grid-cols-[repeat(auto-fill,minmax(min(100%,18.5rem),1fr))] gap-4">
          {[0, 1, 2].map((row) => (
            <div key={row} className="space-y-4 rounded-xl border bg-card p-4">
              <div className="flex items-center gap-3">
                <Skeleton className="size-10 shrink-0" />
                <Skeleton className="h-4 w-2/3" />
              </div>
              <Skeleton className="h-4 w-3/4" />
              <Skeleton className="h-14 w-full" />
              <Skeleton className="h-3 w-1/3" />
            </div>
          ))}
        </div>
      ) : (
        <div className={layout === 'archive' ? 'space-y-3' : 'divide-y rounded-xl border bg-card'}>
          {[0, 1, 2].map((row) => (
            <div key={row} className={layout === 'archive'
              ? 'flex items-center gap-3 rounded-lg border bg-card px-4 py-2.5'
              : 'flex min-h-15 items-center gap-3 px-3 py-2.5'}>
              <Skeleton className="size-9 shrink-0" />
              <div className="grid min-w-0 flex-1 gap-2">
                <Skeleton className="h-4 w-2/3 max-w-56" />
                <Skeleton className="h-3 w-1/2 max-w-72" />
              </div>
              <Skeleton className={layout === 'archive' ? 'h-8 w-20 shrink-0' : 'hidden h-3 w-36 @2xl:block'} />
            </div>
          ))}
        </div>
      )}
    </LoadingState>
  )
}
