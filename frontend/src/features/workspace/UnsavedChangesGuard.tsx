import { useCallback, useEffect, useRef, useState, type RefObject } from 'react'
import { LoaderCircle } from 'lucide-react'
import { useTranslation } from 'react-i18next'
import { useBlocker, type Blocker, type BlockerFunction } from 'react-router-dom'
import {
  AlertDialog, AlertDialogCancel, AlertDialogContent, AlertDialogDescription, AlertDialogFooter, AlertDialogHeader, AlertDialogTitle,
} from '@/components/ui/alert-dialog'
import { Button } from '@/components/ui/button'
import { isAfterDelete, leavesForm } from './leaveForm'

const FIELDS = 'input, textarea, select, [role="checkbox"]'

/**
 * Asks before a navigation discards the unsaved edits of a form, and waits for a save that still runs, so its failure
 * is not missed. Leaves only once the form has nothing unsaved; a failed save keeps the user on the form.
 */
export function UnsavedChangesGuard({ formId, dirty, saving, failed, canSave, onSave, errorMessage }: {
  formId: string
  dirty: boolean
  saving: boolean
  failed: boolean
  canSave: boolean
  onSave: () => Promise<boolean>
  /** Message of a failed save; gets the focus if no field is marked as invalid. */
  errorMessage: RefObject<HTMLElement | null>
}) {
  const { t } = useTranslation()
  const unsaved = dirty || saving
  const blocker = useBlocker(useCallback<BlockerFunction>(({ currentLocation, nextLocation, historyAction }) =>
    // The history keeps the state of the entry, so going back to it later is asked about again.
    unsaved && leavesForm(currentLocation, nextLocation) && (historyAction === 'POP' || !isAfterDelete(nextLocation)), [unsaved]))
  const blocked = blocker.state === 'blocked'
  // Set while a save decides whether the user leaves: one that was running already, or "Save" in this dialog.
  const [waiting, setWaiting] = useState(false)
  const [submitting, setSubmitting] = useState(false)
  // The form was not saved, e.g. as a required field is empty; such a save never starts.
  const [rejected, setRejected] = useState(false)
  const lastField = useRef<HTMLElement>(null)
  const focusOnStay = useRef<'field' | 'error'>(null)
  const left = useRef<Blocker>(null)

  const finished = blocked && waiting && !saving && !submitting
  if (blocked && saving && !waiting) setWaiting(true)
  // Edited while it was saved, so there is something new to ask about.
  if (finished && dirty && !failed && !rejected) setWaiting(false)
  if (!blocked && (waiting || rejected)) {
    setWaiting(false)
    setRejected(false)
  }

  const leave = useCallback(() => {
    // The router updates in a transition, so the same blocker can be rendered once more.
    if (left.current === blocker) return
    left.current = blocker
    blocker.proceed?.()
  }, [blocker])

  const stay = useCallback((focus: 'field' | 'error') => {
    focusOnStay.current = focus
    blocker.reset?.()
  }, [blocker])

  useEffect(() => {
    if (blocked && !unsaved && !submitting) leave()
    else if (finished && (failed || rejected)) stay('error')
  }, [blocked, unsaved, submitting, finished, failed, rejected, leave, stay])

  // Reload, closing the tab and links out of the app; the browser shows its own question.
  useEffect(() => {
    if (!unsaved) return
    const ask = (event: BeforeUnloadEvent) => event.preventDefault()
    window.addEventListener('beforeunload', ask)
    return () => window.removeEventListener('beforeunload', ask)
  }, [unsaved])

  useEffect(() => {
    const form = document.getElementById(formId)
    const remember = ({ target }: FocusEvent) => {
      if (target instanceof HTMLElement && target.matches(FIELDS)) lastField.current = target
    }
    form?.addEventListener('focusin', remember)
    return () => form?.removeEventListener('focusin', remember)
  }, [formId])

  async function saveAndLeave() {
    setWaiting(true)
    setSubmitting(true)
    const saved = await onSave()
    setRejected(!saved)
    setSubmitting(false)
  }

  function restoreFocus(event: Event) {
    const focus = focusOnStay.current
    // After leaving, the focus returns to the link or button that was used.
    if (!focus) return
    focusOnStay.current = null
    event.preventDefault()
    const form = document.getElementById(formId)
    const invalid = focus === 'error' ? form?.querySelector<HTMLElement>('[aria-invalid="true"]') ?? errorMessage.current : null
    const field = lastField.current?.isConnected ? lastField.current : form?.querySelector<HTMLElement>(FIELDS)
    ;(invalid ?? field)?.focus()
  }

  return (
    <AlertDialog open={blocked} onOpenChange={(open) => { if (!open) stay('field') }}>
      <AlertDialogContent onCloseAutoFocus={restoreFocus}>
        <AlertDialogHeader>
          <AlertDialogTitle>{t(waiting ? 'ui:unsavedChanges.savingTitle' : 'ui:unsavedChanges.title')}</AlertDialogTitle>
          <AlertDialogDescription role={waiting ? 'status' : undefined}>
            {t(waiting ? 'ui:unsavedChanges.savingDescription' : 'ui:unsavedChanges.description')}
          </AlertDialogDescription>
        </AlertDialogHeader>
        <AlertDialogFooter>
          <AlertDialogCancel>{t('ui:cancel')}</AlertDialogCancel>
          <Button type="button" variant="destructive" disabled={waiting} onClick={leave}>{t('ui:unsavedChanges.discard')}</Button>
          {canSave && (
            <Button type="button" disabled={waiting} aria-busy={waiting || undefined} onClick={() => void saveAndLeave()}>
              {waiting && <LoaderCircle aria-hidden="true" className="motion-safe:animate-spin" />}
              {t('ui:unsavedChanges.save')}
            </Button>
          )}
        </AlertDialogFooter>
      </AlertDialogContent>
    </AlertDialog>
  )
}
