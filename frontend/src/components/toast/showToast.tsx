import { toast } from 'sonner'
import { ActionToast, type ActionToastProps } from './ActionToast'

/** Toasts with an action stay long enough to reach it after reading the toast. */
const ACTION_DURATION = 8000

/** Shows an `ActionToast` through the app's `Toaster` (ADR 0007); the entry point for toasts of all features. */
export function showToast(props: Omit<ActionToastProps, 'id'>) {
  return toast.custom((id) => <ActionToast id={id} {...props} />, { duration: props.action ? ACTION_DURATION : undefined })
}
