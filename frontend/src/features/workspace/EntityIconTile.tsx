import { cn } from '@/lib/utils'
import type { EntityType } from '../../api/models/tree'
import { ENTITY_ICONS } from '@/lib/entityIcons'

/** Icon of an element type in a box, as in the "+ New" menu and its dialogs. */
export function EntityIconTile({ type, className }: { type: EntityType; className?: string }) {
  const Icon = ENTITY_ICONS[type]
  return (
    <span aria-hidden="true" className={cn('flex size-8 shrink-0 items-center justify-center rounded-md bg-muted text-muted-foreground', className)}>
      <Icon className="size-4" />
    </span>
  )
}
