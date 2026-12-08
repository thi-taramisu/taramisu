import { useEffect } from 'react'
import { useTranslation } from 'react-i18next'
import { toast } from 'sonner'
import { Toaster } from '@/components/ui/sonner'

/** Mounted once per login, outside the routes so feedback survives navigation. */
export function ToastNotifications() {
  const { t } = useTranslation()
  useEffect(() => () => { toast.dismiss() }, [])
  return <Toaster position="bottom-right" containerAriaLabel={t('feedback.notifications')} />
}
