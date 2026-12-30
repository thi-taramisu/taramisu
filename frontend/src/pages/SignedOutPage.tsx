import type { ReactNode } from 'react'
import { useTranslation } from 'react-i18next'
import { Link } from 'react-router-dom'
import { Logo } from '@/components/layout/Logo'
import { Button } from '@/components/ui/button'

export function SignedOutPage({ children }: { children?: ReactNode }) {
  const { t } = useTranslation()
  return (
    <main className="grid min-h-dvh place-items-center px-4 py-6">
      <div className="flex w-full max-w-md flex-col gap-6 rounded-2xl border bg-card p-5 text-card-foreground shadow-sm sm:p-8">
        <Logo className="h-3.5 w-auto self-start text-black dark:text-white" />
        <h1 className="text-balance text-2xl leading-tight font-semibold tracking-tight">{t('ui:signedOut')}</h1>
        {children ?? (
          <Button className="h-10.5" asChild>
            <Link to="/projects">{t('navigation.signIn')}</Link>
          </Button>
        )}
      </div>
    </main>
  )
}
