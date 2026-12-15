import { useCallback, useEffect, useMemo, useRef, useState, type ReactNode } from 'react'
import { matchPath, useLocation } from 'react-router-dom'
import { useAuth } from '@/auth/useAuth'
import { SearchContext } from './SearchContext'
import { SearchDialog } from './SearchDialog'

/** One search session across all routes; opening starts with that route's project filter. */
export function SearchProvider({ children }: { children: ReactNode }) {
  const { status, user } = useAuth()
  const identity = JSON.stringify([status, user?.sub])
  const signedIn = status === 'authenticated'
  const { pathname } = useLocation()
  const [session, setSession] = useState({ key: 0, identity, open: false, projectId: '' })
  const opener = useRef<HTMLElement | null>(null)
  const openSearch = useCallback(() => {
    if (!signedIn) return
    opener.current = document.activeElement instanceof HTMLElement ? document.activeElement : null
    const projectId = matchPath('/projects/:projectId/*', pathname)?.params.projectId ?? ''
    setSession((previous) => ({ key: previous.key + 1, identity, open: true, projectId }))
  }, [identity, pathname, signedIn])
  const context = useMemo(() => ({ openSearch }), [openSearch])

  useEffect(() => {
    if (!signedIn) return
    function shortcut(event: KeyboardEvent) {
      if (event.defaultPrevented || event.repeat || event.altKey || !(event.ctrlKey || event.metaKey) || event.key.toLowerCase() !== 'k') return
      event.preventDefault()
      // Do not open a second modal over an edit or confirmation dialog.
      if (!session.open && document.querySelector('dialog[open], [role="dialog"], [role="alertdialog"]')) return
      if (session.open) setSession((previous) => ({ ...previous, open: false }))
      else openSearch()
    }
    window.addEventListener('keydown', shortcut)
    return () => window.removeEventListener('keydown', shortcut)
  }, [openSearch, session.open, signedIn])

  // Close the dialog when the route changes or the signed-in session ends.
  const [previousPath, setPreviousPath] = useState(pathname)
  if (previousPath !== pathname) {
    setPreviousPath(pathname)
  }
  if ((previousPath !== pathname || session.identity !== identity) && session.open) {
    setSession((previous) => ({ ...previous, open: false }))
  }

  return (
    <SearchContext.Provider value={context}>
      {children}
      {signedIn && session.key > 0 && (
        <SearchDialog
          key={session.key}
          sessionId={session.key}
          open={session.open}
          projectId={session.projectId}
          onOpenChange={(open) => setSession((previous) => ({ ...previous, open }))}
          returnFocus={() => {
            if (opener.current?.isConnected) opener.current.focus()
          }}
        />
      )}
    </SearchContext.Provider>
  )
}
