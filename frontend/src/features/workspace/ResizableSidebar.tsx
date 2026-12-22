import { useId, type ReactNode } from 'react'
import { cn } from '@/lib/utils'
import { SidebarResizeHandle } from './SidebarResizeHandle'
import { SIDEBAR_WIDTH, useSidebarWidth } from './useSidebarWidth'

type ResizableSidebarProps = {
  label: string
  reservedWidth?: number
  resizeLabel: string
  className?: string
  children: ReactNode
}

/**
 * Navigation sidebar with a resize handle on its right edge. The width state lives here so that dragging re-renders
 * only the sidebar frame: `children` and the sibling content keep their element identity and are not re-rendered.
 */
export function ResizableSidebar({ label, resizeLabel, reservedWidth, className, children }: ResizableSidebarProps) {
  const id = useId()
  const { width, min, max, setWidth } = useSidebarWidth(reservedWidth)

  return (
    <>
      {/* The sidebar does not scroll itself: its content chooses the part that scrolls, so a footer can stay outside the scrollbar. */}
      <nav id={id} aria-label={label} style={{ width }} className={cn('relative shrink-0 overflow-hidden border-r', className)}>
        {children}
      </nav>
      <SidebarResizeHandle
        controls={id}
        label={resizeLabel}
        width={width}
        min={min}
        max={max}
        defaultWidth={SIDEBAR_WIDTH.default}
        onResize={setWidth}
      />
    </>
  )
}
