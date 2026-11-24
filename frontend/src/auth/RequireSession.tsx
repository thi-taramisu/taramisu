import { useEffect, useRef, useState } from 'react'
import { Outlet, useLocation } from 'react-router-dom'
import { useTranslation } from 'react-i18next'
import { useAuth } from './useAuth'

export function RequireSession() {
  const { status, signIn } = useAuth()
  const { pathname, search } = useLocation()
  const { t } = useTranslation()
  const attempted = useRef(false)
  const [failed, setFailed] = useState(false)

  useEffect(() => {
    if (status !== 'unauthenticated') {
      attempted.current = false
      return
    }
    if (attempted.current) return
    attempted.current = true
    void signIn(pathname + search).catch(() => setFailed(true))
  }, [pathname, search, signIn, status])

  if (status === 'authenticated') return <Outlet />

  return (
    <main className="mx-auto flex min-h-screen max-w-md flex-col justify-center gap-4 p-6">
      <p role={failed ? 'alert' : 'status'}>
        {t(status === 'signing-out' ? 'ui:signingOut' : status === 'refreshing' ? 'ui:restoringSession' : failed ? 'ui:signInError' : 'ui:redirectingToSignIn')}
      </p>
    </main>
  )
}
