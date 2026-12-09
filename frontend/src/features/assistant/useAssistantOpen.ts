import { useState } from 'react'

const STORAGE_KEY = 'taramisu.assistant.open'

function loadOpen(): boolean {
  try {
    return localStorage.getItem(STORAGE_KEY) === '1'
  } catch {
    return false
  }
}

/**
 * Whether the assistant panel is open. The project list and the workspace share it through localStorage, so the
 * panel stays open when the user opens a project and after a reload.
 */
export function useAssistantOpen(): [boolean, (open: boolean) => void] {
  const [open, setOpenState] = useState(loadOpen)

  function setOpen(next: boolean) {
    setOpenState(next)
    try {
      localStorage.setItem(STORAGE_KEY, next ? '1' : '0')
    } catch {
      // Storage unavailable: the panel state is just not remembered.
    }
  }

  return [open, setOpen]
}
