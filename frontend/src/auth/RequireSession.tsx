import { Activity, useEffect, useRef, useState } from 'react'
import { Outlet, useLocation } from 'react-router-dom'
import { useTranslation } from 'react-i18next'
import { Button } from '@/components/ui/button'
import { SignedOutPage } from '@/pages/SignedOutPage'
import { AuthLoading } from './AuthLoading'
import { useAuth } from './useAuth'

export function RequireSession() {
  const { status, signIn, signedOutInAnotherTab } = useAuth()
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
    if (status !== 'unauthenticated' || signedOutInAnotherTab) {
      attempted.current = null
      return
    }
    if (attempted.current === restoration) return
    attempted.current = restoration
    void signIn(pathname + search).catch(() => setFailed(true))
  }, [pathname, restoration, search, signIn, signedOutInAnotherTab, status])

  // A cold restore must authenticate before mounting any application page.
  const [wasAuthenticated, setWasAuthenticated] = useState(false)
  const keepPage = status === 'authenticated' || (wasAuthenticated && status === 'refreshing')
  if (wasAuthenticated !== keepPage) setWasAuthenticated(keepPage)

  if (signedOutInAnotherTab && status === 'unauthenticated') {
    return <SignedOutPage>
      <Button className="h-10.5" onClick={() => void signIn(pathname + search).catch(() => setFailed(true))}>{t('navigation.signIn')}</Button>
      {failed && <p role="alert" className="text-sm text-destructive">{t('ui:signInError')}</p>}
    </SignedOutPage>
  }

  if (status === 'sign-in-failed' || (failed && status === 'unauthenticated')) {
    return (
      <main className="mx-auto flex min-h-screen max-w-md flex-col justify-center gap-4 p-6">
        <p role="alert">{t('ui:signInError')}</p>
        <Button onClick={() => void signIn(pathname + search).catch(() => setFailed(true))}>
          {t('ui:tryAgain')}
        </Button>
      </main>
    )
  }

  return (
    <>
      {keepPage && <Activity mode={status === 'refreshing' ? 'hidden' : 'visible'}><Outlet /></Activity>}
      {status !== 'authenticated' && (
        <AuthLoading label={t(
          status === 'signing-out' ? 'ui:signingOut'
            : status === 'refreshing' ? 'ui:restoringSession'
              : 'ui:redirectingToSignIn',
        )} />
      )}
    </>
  )
}
