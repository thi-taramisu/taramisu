import { useState, useSyncExternalStore } from 'react'
import { useLocation } from 'react-router-dom'

const STORAGE_KEY = 'taramisu.sidebar.collapsed'
const PHONE = '(max-width: 639px)'

/** Shared look of the links and buttons in the sidebar. */
export const SIDEBAR_ITEM = 'h-9 w-full justify-start gap-2.5 rounded-md px-2.5 font-normal text-muted-foreground aria-pressed:bg-sidebar-accent aria-pressed:font-medium aria-pressed:text-sidebar-accent-foreground aria-[current=page]:bg-sidebar-accent aria-[current=page]:font-medium aria-[current=page]:text-sidebar-accent-foreground'

function subscribe(onChange: () => void) {
  const query = window.matchMedia?.(PHONE)
  query?.addEventListener?.('change', onChange)
  return () => query?.removeEventListener?.('change', onChange)
}

const isPhone = () => window.matchMedia?.(PHONE).matches ?? false

function readCollapsed() {
  try {
    return localStorage.getItem(STORAGE_KEY) === 'true'
  } catch {
    return false
  }
}

/**
 * Open state of the sidebar, the same on every page. On a phone it is a drawer that closes on navigation; on wider
 * screens it stays as the user left it.
 */
export function useSidebar() {
  const phone = useSyncExternalStore(subscribe, isPhone)
  const { key } = useLocation()
  const [openedAt, setOpenedAt] = useState<string | null>(null)
  const [collapsed, setCollapsed] = useState(readCollapsed)
  const open = phone ? openedAt === key : !collapsed

  function toggle() {
    if (phone) return setOpenedAt(open ? null : key)
    setCollapsed(open)
    try {
      localStorage.setItem(STORAGE_KEY, String(open))
    } catch {
      // Without storage the choice lasts until the next page.
    }
  }

  return { open, phone, toggle, close: () => setOpenedAt(null) }
}
