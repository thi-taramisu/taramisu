import { useId, type ReactNode } from 'react'
import { cn } from '@/lib/utils'
import { SidebarResizeHandle } from './SidebarResizeHandle'
import { SIDEBAR_WIDTH, useSidebarWidth } from './useSidebarWidth'

type ResizableSidebarProps = {
  id?: string
  label: string
  resizeLabel: string
  className?: string
  children: ReactNode
}

/**
 * Navigation sidebar with a resize handle on its right edge. The width state lives here so that dragging re-renders
 * only the sidebar frame: `children` and the sibling content keep their element identity and are not re-rendered.
 */
export function ResizableSidebar({ id: fixedId, label, resizeLabel, className, children }: ResizableSidebarProps) {
  const generatedId = useId()
  const id = fixedId ?? generatedId
  const { width, min, max, setWidth } = useSidebarWidth()

  return (
    <>
      {/* relative keeps absolutely positioned content such as sr-only text inside the scroll area; it would extend the page otherwise. */}
      <nav id={id} aria-label={label} style={{ width }} className={cn('relative shrink-0 overflow-y-auto border-r', className)}>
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
