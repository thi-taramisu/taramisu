import { Skeleton } from '@/components/ui/skeleton'
import { LoadingState } from './LoadingState'

export function GraphSkeleton({ label }: { label: string }) {
  return <LoadingState label={label}><GraphSkeletonContent /></LoadingState>
}

/** Decorative graph shell, also used inside an entity's initial loading state. */
export function GraphSkeletonContent() {
  return <div className="min-h-[600px] overflow-hidden rounded-xl border">
    <div className="flex items-center justify-between gap-4 border-b px-4 py-3">
      <Skeleton className="h-6 w-28" /><Skeleton className="h-6 w-40" />
    </div>
    <div className="flex min-h-[480px] items-center justify-around gap-4 px-6">
      <Skeleton className="h-20 w-40 rounded-[2rem]" />
      <Skeleton className="h-24 w-48 rounded-[2rem]" />
      <Skeleton className="hidden h-20 w-40 rounded-[2rem] sm:block" />
    </div>
    <div className="border-t p-4"><Skeleton className="h-4 w-3/4" /></div>
  </div>
}
