import { Activity, useEffect, useRef, useState } from 'react'
import { Outlet, useLocation } from 'react-router-dom'
import { useTranslation } from 'react-i18next'
import { Button } from '@/components/ui/button'
import { useAuth } from './useAuth'

export function RequireSession() {
  const { status, signIn } = useAuth()
  const { pathname, search } = useLocation()
  const { t } = useTranslation()
  const attempted = useRef<number | null>(null)
  const [failed, setFailed] = useState(false)
  const [restoration, setRestoration] = useState(0)

  useEffect(() => {
    const resume = (event: PageTransitionEvent) => {
      if (!event.persisted) return
      setFailed(false)
      setRestoration((value) => value + 1)
    }
    window.addEventListener('pageshow', resume)
    return () => window.removeEventListener('pageshow', resume)
  }, [])

  useEffect(() => {
    if (status !== 'unauthenticated') {
      attempted.current = null
      return
    }
    if (attempted.current === restoration) return
    attempted.current = restoration
    void signIn(pathname + search).catch(() => setFailed(true))
  }, [pathname, restoration, search, signIn, status])

  // A cold restore must authenticate before mounting any application page.
  const [wasAuthenticated, setWasAuthenticated] = useState(false)
  const keepPage = status === 'authenticated' || (wasAuthenticated && status === 'refreshing')
  if (wasAuthenticated !== keepPage) setWasAuthenticated(keepPage)

  const showError = status === 'sign-in-failed' || (failed && status === 'unauthenticated')
  return (
    <>
      {keepPage && <Activity mode={status === 'refreshing' ? 'hidden' : 'visible'}><Outlet /></Activity>}
      {status !== 'authenticated' && (
        <main className="mx-auto flex min-h-screen max-w-md flex-col justify-center gap-4 p-6">
          <p role={showError ? 'alert' : 'status'}>
            {t(status === 'signing-out' ? 'ui:signingOut' : status === 'refreshing' ? 'ui:restoringSession' : showError ? 'ui:signInError' : 'ui:redirectingToSignIn')}
          </p>
          {showError && (
            <Button onClick={() => void signIn(pathname + search).catch(() => setFailed(true))}>
              {t('ui:tryAgain')}
            </Button>
          )}
        </main>
      )}
    </>
  )
}
