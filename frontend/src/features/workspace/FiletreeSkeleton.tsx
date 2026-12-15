import { useTranslation } from 'react-i18next'
import { LoadingState } from '@/components/loading/LoadingState'
import { Skeleton } from '@/components/ui/skeleton'

export function FiletreeSkeleton() {
  const { t } = useTranslation()
  return <LoadingState label={t('ui:loadingElements')} className="px-2 py-2">
    <div className="grid gap-1">
      {[0, 1, 2, 2, 1, 2, 0].map((level, index) => (
        <div key={index} className="flex h-7 items-center gap-2" style={{ paddingLeft: level * 16 }}>
          <Skeleton className="size-3.5 shrink-0 rounded-sm" />
          <Skeleton className={index % 2 ? 'h-3.5 w-24' : 'h-3.5 w-32'} />
        </div>
      ))}
    </div>
  </LoadingState>
}
