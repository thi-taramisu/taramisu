import { useEffect, useRef, useState } from 'react'
import { useNavigate, useSearchParams } from 'react-router-dom'
import { useAuth } from '@/auth/useAuth'
import { Button } from '@/components/ui/button'
import { useTranslation } from 'react-i18next'

export function AuthCallbackPage() {
  const { t } = useTranslation()
  const [searchParams] = useSearchParams()
  const navigate = useNavigate()
  const { completeCallback, signIn, status } = useAuth()
  const [failed, setFailed] = useState(false)
  const handledRef = useRef(false)

  useEffect(() => {
    if (handledRef.current) return
    handledRef.current = true

    completeCallback(searchParams)
      .then((returnTo) => {
        navigate(returnTo, { replace: true })
      })
      // A code already used (a duplicated or restored callback tab): if the browser is signed in, carry on. On purpose
      // for any failure, as the login in place works; the page this sign-in was to return to is not kept then.
      .catch(() => (status === 'authenticated' ? navigate('/projects', { replace: true }) : setFailed(true)))
  }, [completeCallback, navigate, searchParams, status])

  if (failed) {
    return (
      <main className="mx-auto flex min-h-screen max-w-md flex-col justify-center gap-4 p-6">
        <h1 className="text-2xl font-semibold">{t('ui:signInFailed')}</h1>
        <p role="alert" className="text-sm text-destructive">
          {t('ui:signInError')}
        </p>
        <div className="flex gap-3">
          <Button type="button" onClick={() => void signIn('/projects')}>
            {t('ui:tryAgain')}
          </Button>
          <Button type="button" variant="outline" onClick={() => navigate('/projects')}>
            {t('navigation.backToProjects')}
          </Button>
        </div>
      </main>
    )
  }

  return (
    <main className="mx-auto flex min-h-screen max-w-md flex-col justify-center gap-2 p-6">
      <h1 className="text-xl font-semibold">{t('ui:completingSignIn')}</h1>
      <p className="text-sm text-muted-foreground">
        {t('ui:authExchange')}
      </p>
    </main>
  )
}
