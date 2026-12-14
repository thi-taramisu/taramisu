import type { ReactNode } from 'react'
import { cn } from '@/lib/utils'

/** One announcement per loading region; placeholders never add fake controls to the tab order. */
export function LoadingState({ label, className, children }: {
  label: string
  className?: string
  children: ReactNode
}) {
  return (
    <div className={cn('min-w-0', className)} data-slot="loading-state">
      <output aria-label={label} className="sr-only">{label}</output>
      <div aria-hidden="true">{children}</div>
    </div>
  )
}
