import { useCallback, useEffect, useRef } from 'react'
import { showToast } from './showToast'

/** Async action feedback belongs to the mounted page and login that started it. */
export function useActionToast() {
  const active = useRef(true)
  useEffect(() => {
    active.current = true
    return () => { active.current = false }
  }, [])
  return useCallback((...args: Parameters<typeof showToast>) => {
    if (active.current) return showToast(...args)
  }, [])
}
