import { useState, type DragEvent } from 'react'
import { useAttachmentUploads, type AttachmentTarget } from './attachmentUploadContext'

/** Internal tree dragging uses text/plain, never Files. Do not consume its events. */
export const isFileDrag = (event: DragEvent) => Array.from(event.dataTransfer?.types ?? []).includes('Files')

export function useAttachmentDrop(target?: AttachmentTarget) {
  const { canEdit, enqueue } = useAttachmentUploads()
  const [over, setOver] = useState(false)
  const enabled = canEdit && Boolean(target)
  function accept(event: DragEvent<HTMLElement>) {
    if (!isFileDrag(event)) return false
    event.preventDefault()
    event.stopPropagation()
    event.dataTransfer.dropEffect = enabled ? 'copy' : 'none'
    return true
  }
  return {
    over: enabled && over,
    props: {
      onDragEnter: (event: DragEvent<HTMLElement>) => { if (accept(event)) setOver(true) },
      onDragOver: (event: DragEvent<HTMLElement>) => { if (accept(event)) setOver(true) },
      onDragLeave: (event: DragEvent<HTMLElement>) => {
        if (isFileDrag(event) && !(event.relatedTarget instanceof Node && event.currentTarget.contains(event.relatedTarget))) setOver(false)
      },
      onDrop: (event: DragEvent<HTMLElement>) => {
        if (!accept(event)) return
        setOver(false)
        if (enabled && target) enqueue(target, Array.from(event.dataTransfer.files))
      },
    },
  }
}
