import { useEffect, useRef } from 'react'
import { useLocation, useNavigate } from 'react-router-dom'

/** Router state of a link to a Definition tab that should start with renaming the element. */
export const RENAME = { rename: true }

/** Ref for the name field: focuses it once per `RENAME` navigation, as soon as the form is there. */
export function useRenameFocus() {
  const field = useRef<HTMLInputElement>(null)
  const location = useLocation()
  const navigate = useNavigate()
  useEffect(() => {
    if (!(location.state as Partial<typeof RENAME> | null)?.rename) return
    field.current?.focus()
    // Like entering the field with Tab: typing replaces the name, an arrow key keeps it.
    field.current?.select()
    // The browser keeps the state in its history, so a reload or Back would focus the field again.
    void navigate(location, { replace: true, state: null })
  }, [location, navigate])
  return field
}
