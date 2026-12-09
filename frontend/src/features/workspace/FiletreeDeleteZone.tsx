import { useContext, useState } from 'react'
import { createPortal } from 'react-dom'
import { Trash2 } from 'lucide-react'
import { useTranslation } from 'react-i18next'
import { entityTitle } from './entities'
import { isDeletable } from './treeDragDrop'
import { DragContext } from './useFiletreeDrag'

/**
 * Drop area for deleting, shown at the bottom centre only while an element that can be deleted is dragged. The
 * drop opens the confirmation of that element, so nothing is deleted by the drop alone.
 */
export function FiletreeDeleteZone() {
  const { t } = useTranslation()
  const { drag, setDrag, onDelete } = useContext(DragContext)
  const [over, setOver] = useState(false)
  // `isDeletable` decides which types are offered; `onDelete` in `WorkspaceLayout` opens their confirmation.
  if (!drag || !isDeletable(drag.node.type) || !onDelete) return null

  return createPortal(
    <div
      data-delete-zone
      onDragOver={(event) => {
        event.preventDefault()
        if (event.dataTransfer) event.dataTransfer.dropEffect = 'move'
      }}
      onDragEnter={() => setOver(true)}
      onDragLeave={(event) => { if (!event.currentTarget.contains(event.relatedTarget as Node | null)) setOver(false) }}
      onDrop={(event) => {
        event.preventDefault()
        setDrag(undefined)
        onDelete(drag.node)
      }}
      className={`fixed bottom-6 left-1/2 z-50 flex -translate-x-1/2 items-center gap-2 rounded-full border px-5 py-3 text-sm font-medium shadow-lg animate-in fade-in slide-in-from-bottom-4 motion-reduce:animate-none ${
        over ? 'scale-105 border-destructive bg-destructive text-white' : 'border-destructive/40 bg-background text-destructive'
      } transition-transform motion-reduce:transition-none`}
    >
      <Trash2 aria-hidden="true" className="size-4" />
      {t('navigation.dropToDelete', { name: entityTitle(drag.node) })}
    </div>,
    document.body,
  )
}
