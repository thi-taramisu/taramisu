import { toast } from 'sonner'
import { ActionToast, type ActionToastProps } from './ActionToast'

/** Toasts with actions stay long enough to reach it after reading the toast. */
const ACTION_DURATION = 8000

/** Shows an `ActionToast` through the app's `Toaster` (ADR 0008); the entry point for toasts of all features. */
export function showToast(props: Omit<ActionToastProps, 'id'>, id?: string) {
  return toast.custom((toastId) => <ActionToast id={toastId} {...props} />, { id, duration: props.actions?.length ? ACTION_DURATION : undefined })
}
