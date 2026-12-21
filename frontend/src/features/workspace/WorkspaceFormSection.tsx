import { useId, type ReactNode } from 'react'
import { cn } from '@/lib/utils'

export function WorkspaceFormSection({ title, children, className }: {
  title: string
  children: ReactNode
  className?: string
}) {
  const id = useId()
  return (
    <section aria-labelledby={id} className="min-w-0 rounded-xl border bg-card text-card-foreground">
      <h2 id={id} className="border-b px-4 py-3 text-sm font-semibold">{title}</h2>
      <div className={cn('grid gap-4 p-4', className)}>{children}</div>
    </section>
  )
}
