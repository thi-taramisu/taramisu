import type { Ref } from 'react'
import { createPortal } from 'react-dom'
import { useTranslation } from 'react-i18next'
import { ENTITY_ICONS } from '@/lib/entityIcons'
import { formatEntityId } from './entities'
import type { TreeDrag } from './treeDragDrop'

/**
 * Card the pointer carries while dragging (#349): icon, type and ID, and the name in bold. The browser copies it once
 * when the drag starts, so it is rendered only for that moment. It sits inside the viewport behind the page: Safari
 * draws an empty image for elements outside the viewport, and the copy shows the card itself, not what covers it.
 */
export function FiletreeDragPreview({ drag, ref }: { drag: TreeDrag | undefined; ref: Ref<HTMLDivElement> }) {
  const { t } = useTranslation()
  if (!drag) return null
  const { node } = drag
  const Icon = ENTITY_ICONS[node.type]

  return createPortal(
    <div ref={ref} aria-hidden="true" className="pointer-events-none fixed top-0 left-0 -z-10 flex max-w-72 items-center gap-2 rounded-md border border-primary bg-background px-2.5 py-1.5 text-foreground shadow-lg">
      <Icon className="size-4 shrink-0 text-muted-foreground" />
      <div className="grid min-w-0 leading-tight">
        <span className="text-[11px] text-muted-foreground">{[t(`entities.${node.type}`), formatEntityId(node.code)].filter(Boolean).join(' ')}</span>
        <span className="truncate text-[13px] font-semibold">{node.name}</span>
      </div>
    </div>,
    document.body,
  )
}
