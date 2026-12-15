import { useSyncExternalStore } from 'react'

export type Theme = 'light' | 'dark'
// Also used by the blocking startup script in public/theme-init.js.
export const THEME_STORAGE_KEY = 'taramisu.theme'
const THEME_EVENT = 'taramisu:theme-change'

function applyTheme(theme: Theme) {
  document.documentElement.classList.toggle('dark', theme === 'dark')
  document.documentElement.style.colorScheme = theme
}
function currentTheme(): Theme {
  return document.documentElement.classList.contains('dark') ? 'dark' : 'light'
}
function subscribe(listener: () => void) {
  function syncStorage(event: StorageEvent) {
    if (event.key !== THEME_STORAGE_KEY && event.key !== null) return
    applyTheme(event.newValue === 'dark' ? 'dark' : 'light')
    listener()
  }
  window.addEventListener(THEME_EVENT, listener)
  window.addEventListener('storage', syncStorage)
  return () => {
    window.removeEventListener(THEME_EVENT, listener)
    window.removeEventListener('storage', syncStorage)
  }
}
export function setTheme(theme: Theme) {
  applyTheme(theme)
  try {
    localStorage.setItem(THEME_STORAGE_KEY, theme)
  } catch {
    // Keep the toggle usable when persistence is unavailable.
  }
  window.dispatchEvent(new Event(THEME_EVENT))
}
export function useTheme() {
  return useSyncExternalStore(subscribe, currentTheme, () => 'light' as const)
}
