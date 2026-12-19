import { Skeleton } from '@/components/ui/skeleton'
import { LoadingState } from './LoadingState'
import { GraphSkeletonContent } from './GraphSkeleton'

function FormFields({ fields }: { fields: number }) {
  return <div className="grid max-w-3xl gap-4">
    {Array.from({ length: fields }, (_, index) => (
      <div key={index} className="grid gap-2">
        <Skeleton className="h-4 w-28" />
        <Skeleton className={index === fields - 1 ? 'h-32 w-full' : 'h-9 w-full'} />
      </div>
    ))}
    <Skeleton className="h-9 w-20" />
  </div>
}

export function FormSkeleton({ label, fields = 3 }: { label: string; fields?: number }) {
  return <LoadingState label={label}><FormFields fields={fields} /></LoadingState>
}

export function EntityPageSkeleton({ label, graph = false }: { label: string; graph?: boolean }) {
  return <LoadingState label={label} className="space-y-4">
    <div className="mb-4 grid gap-3">
      <Skeleton className="h-4 w-56 max-w-full" />
      <Skeleton className="h-3 w-24" />
      <Skeleton className="h-7 w-72 max-w-full" />
      {!graph && <div className="flex gap-4 border-b pb-3">
        <Skeleton className="h-5 w-20" /><Skeleton className="h-5 w-20" /><Skeleton className="h-5 w-20" />
      </div>}
    </div>
    {graph ? <GraphSkeletonContent /> : <FormFields fields={3} />}
  </LoadingState>
}

export function TableSkeleton({ label, columns = 5 }: { label: string; columns?: number }) {
  return <LoadingState label={label} className="overflow-x-auto rounded-lg border">
    <div className="min-w-[32rem] divide-y">
      {Array.from({ length: 5 }, (_, row) => (
        <div key={row} className="grid gap-4 px-4 py-3" style={{ gridTemplateColumns: `repeat(${columns}, minmax(0, 1fr))` }}>
          {Array.from({ length: columns }, (_cell, column) => <Skeleton key={column} className={row === 0 ? 'h-4 w-2/3' : 'h-5 w-full'} />)}
        </div>
      ))}
    </div>
  </LoadingState>
}

export function ListSkeleton({ label }: { label: string }) {
  return <LoadingState label={label}>
    <div className="divide-y rounded-lg border">
      {[0, 1, 2].map((row) => <div key={row} className="flex items-center gap-3 p-3">
        <Skeleton className="size-8 shrink-0" />
        <div className="grid flex-1 gap-2"><Skeleton className="h-4 w-2/3" /><Skeleton className="h-3 w-1/3" /></div>
      </div>)}
    </div>
  </LoadingState>
}
