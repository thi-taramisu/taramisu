import { useState } from 'react'

function loadOpen(key: string, defaultOpen: boolean): boolean {
  try {
    const stored = localStorage.getItem(key)
    return stored === null ? defaultOpen : stored === '1'
  } catch {
    return defaultOpen
  }
}

export function usePanelOpen(key: string, defaultOpen: boolean): [boolean, (open: boolean) => void] {
  const [open, setOpenState] = useState(() => loadOpen(key, defaultOpen))

  function setOpen(next: boolean) {
    setOpenState(next)
    try {
      localStorage.setItem(key, next ? '1' : '0')
    } catch {
      // Storage unavailable: the panel state is just not remembered.
    }
  }

  return [open, setOpen]
}
