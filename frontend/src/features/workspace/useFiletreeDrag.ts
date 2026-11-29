import { createContext, useContext, useEffect, useRef, useState, type DragEvent } from 'react'
import type { TreeNode } from '../../api/models/tree'
import { entityTitle } from './entities'
import { canDrop, isDeletable, isLinkable, type TreeDrag } from './treeDragDrop'

// Drag and drop in the sidebar tree (#349): the dragged position and the drop targets.

/** Linking by dragging (#349); without the callbacks nothing can be dragged, e.g. in a read-only project. */
export interface FiletreeDragProps {
  /** The element was dropped on a parent it can be linked to; the link is added and existing links stay. */
  onLink?: (drag: TreeDrag, target: TreeNode) => void
  /** An element was dropped on the delete zone; only items so far (`isDeletable`). */
  onDelete?: (item: TreeNode) => void
  /** Rules out link targets beyond the tree's rules, e.g. assets without C / I / A properties. */
  canLinkTo?: (target: TreeNode) => boolean
}

interface DragState extends FiletreeDragProps {
  drag?: TreeDrag
  setDrag: (drag: TreeDrag | undefined) => void
  /** Renders the drag card for the given position right away and returns it, for `setDragImage`. */
  renderPreview: (drag: TreeDrag) => HTMLElement | null
  clearPreview: () => void
}

export const DragContext = createContext<DragState>({ setDrag: () => undefined, renderPreview: () => null, clearPreview: () => undefined })

/** Drag and drop of one row: the row is dragged as a position and is a drop target for the elements it can be linked to. */
export function useRowDrag(node: TreeNode, item: TreeNode, parent: TreeNode | undefined) {
  const { drag, setDrag, onLink, onDelete, canLinkTo, renderPreview, clearPreview } = useContext(DragContext)
  const [over, setOver] = useState(false)
  const draggable = (isLinkable(node.type) && onLink !== undefined) || (isDeletable(node.type) && onDelete !== undefined)
  const target = drag !== undefined && onLink !== undefined && canDrop(drag, node, item, canLinkTo)
  const dragged = drag?.node === node && drag.parent === parent

  return {
    state: (dragged ? 'dragged' : over && target ? 'over' : target ? 'target' : undefined) as keyof typeof rowStates | undefined,
    props: {
      draggable: draggable || undefined,
      onDragStart: draggable ? (event: DragEvent<HTMLElement>) => {
        event.stopPropagation()
        // Firefox only starts a drag with data; the drop reads the dragged position from the state instead.
        event.dataTransfer?.setData('text/plain', entityTitle(node))
        if (event.dataTransfer) event.dataTransfer.effectAllowed = 'copyMove'
        const next = { node, item, parent }
        // Instead of the browser's faded snapshot of the row; the browser copies the card right away.
        if (typeof event.dataTransfer?.setDragImage === 'function') {
          const card = renderPreview(next)
          if (card) event.dataTransfer.setDragImage(card, 12, 12)
          setTimeout(clearPreview)
        }
        setDrag(next)
      } : undefined,
      onDragEnd: draggable ? () => setDrag(undefined) : undefined,
      // Without preventDefault the browser shows that the row is no drop target.
      onDragOver: target ? (event: DragEvent<HTMLElement>) => {
        event.preventDefault()
        // The cursor shows a plus: the drop adds a link.
        if (event.dataTransfer) event.dataTransfer.dropEffect = 'copy'
      } : undefined,
      onDragEnter: target ? () => setOver(true) : undefined,
      onDragLeave: target ? (event: DragEvent<HTMLElement>) => {
        if (!event.currentTarget.contains(event.relatedTarget as Node | null)) setOver(false)
      } : undefined,
      onDrop: target ? (event: DragEvent<HTMLElement>) => {
        event.preventDefault()
        setOver(false)
        setDrag(undefined)
        onLink(drag, node)
      } : undefined,
    },
  }
}

export const rowStates = {
  dragged: 'opacity-50',
  target: 'bg-primary/5 ring-1 ring-primary/40',
  over: 'bg-primary/15 ring-2 ring-primary',
}

/** How long something is dragged over a collapsed branch before it opens, as in file managers. */
export const OPEN_ON_DRAG_DELAY = 600

/** Opens a collapsed branch when something is held over it for a moment, so the drop targets inside it can be reached. */
export function useOpenOnDragHover(canOpen: boolean, open: () => void) {
  const { drag } = useContext(DragContext)
  const timer = useRef<ReturnType<typeof setTimeout>>(undefined)
  const active = drag !== undefined && canOpen
  // A drag that ends or opens the branch otherwise must not open it later.
  useEffect(() => {
    if (!active) clearTimeout(timer.current)
  }, [active])
  useEffect(() => () => clearTimeout(timer.current), [])

  if (!active) return {}
  return {
    onDragEnter: () => {
      clearTimeout(timer.current)
      timer.current = setTimeout(open, OPEN_ON_DRAG_DELAY)
    },
    onDragLeave: (event: DragEvent<HTMLElement>) => {
      if (!event.currentTarget.contains(event.relatedTarget as Node | null)) clearTimeout(timer.current)
    },
  }
}

/** Calls each given handler, e.g. the drop target and the hover opening of one row. */
export function combineHandlers<E>(...handlers: (((event: E) => void) | undefined)[]) {
  const defined = handlers.filter((handler) => handler !== undefined)
  return defined.length > 0 ? (event: E) => defined.forEach((handler) => handler(event)) : undefined
}
