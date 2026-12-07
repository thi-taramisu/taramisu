import { useTranslation } from 'react-i18next'
import { Link } from 'react-router-dom'
import { Button } from '@/components/ui/button'

export function SignedOutPage() {
  const { t } = useTranslation()
  return (
    <main className="mx-auto flex min-h-screen max-w-md flex-col items-start justify-center gap-4 p-6">
      <h1 className="text-xl font-semibold">{t('ui:signedOut')}</h1>
      <Button asChild>
        <Link to="/projects">{t('navigation.signIn')}</Link>
      </Button>
    </main>
  )
}
