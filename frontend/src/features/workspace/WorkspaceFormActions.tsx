import { useEffect, useId, useRef, type ReactNode } from 'react'
import { createPortal } from 'react-dom'
import { ArrowRight, Check, LoaderCircle } from 'lucide-react'
import { Link, useLocation, useOutletContext } from 'react-router-dom'
import { useTranslation } from 'react-i18next'
import { Button } from '@/components/ui/button'
import type { useProjectAccess } from '../../api/queries/projects'
import { FormSaveStatus } from './FormSaveStatus'
import { useSaveState } from './saveState'
import { UnsavedChangesGuard } from './UnsavedChangesGuard'

interface NextAction {
  path: string
  label: string
  disabledReason?: string
}

interface SaveControl {
  formId: string
  dirty: boolean
  saving: boolean
  persisted: boolean
  disabledReason?: string
  readOnly: boolean
  /** The visible text that says why Save is disabled or what is unsaved. */
  descriptionId: string
}

function SaveButton({ formId, dirty, saving, persisted, disabledReason, readOnly, descriptionId, onClick, inHeader = false }: SaveControl & {
  onClick: () => void
  inHeader?: boolean
}) {
  const { t } = useTranslation()
  const saved = !dirty && !saving && !disabledReason && persisted
  const label = readOnly ? t('ui:readOnly') : saving ? t('ui:saving') : saved ? t('ui:saved') : t('ui:save')
  const headerLabel = readOnly ? label : saving ? t('ui:savingChanges') : saved ? t('ui:changesSaved') : t('ui:saveChanges')

  // The status is at the end of the form, so the header says itself why there is nothing to save.
  const title = disabledReason ?? (inHeader && !dirty && !saving ? t('ui:noUnsavedChanges') : undefined)

  return (
    <span className="inline-flex" title={title}>
      <Button
        type="submit"
        form={formId}
        onClick={onClick}
        size={inHeader ? 'sm' : 'default'}
        variant={dirty && !disabledReason ? 'default' : 'outline'}
        disabled={!dirty || saving || !!disabledReason}
        aria-busy={saving || undefined}
        aria-label={inHeader ? headerLabel : undefined}
        aria-describedby={descriptionId}
        className="disabled:opacity-75"
      >
        {saving && <LoaderCircle aria-hidden="true" className="motion-safe:animate-spin" />}
        {saved && <Check aria-hidden="true" />}
        {label}
      </Button>
    </span>
  )
}

/** Both Save controls submit the same form. Next uses persisted data. Leaving the form with unsaved edits is asked about. */
export function WorkspaceFormActions({ formId, access, dirty, saving, onSave, persisted = true, busyReason, next, hint, trailing, saveError }: {
  formId: string
  access: ReturnType<typeof useProjectAccess>
  dirty: boolean
  saving: boolean
  /** Saves like submitting the form; false if nothing was saved, e.g. as a required field is empty. */
  onSave: () => Promise<boolean>
  /** False while there is no stored record yet, so an empty form is not shown as saved. */
  persisted?: boolean
  busyReason?: string
  next?: NextAction
  hint?: string
  trailing?: ReactNode
  saveError?: string
}) {
  const { t } = useTranslation()
  const { search } = useLocation()
  const { canEdit, archived } = access
  const header = useOutletContext<HTMLDivElement | null>()
  const statusId = useId()
  const disabledReasonId = useId()
  const reasonId = useId()
  const headerSubmission = useRef(false)
  const errorMessage = useRef<HTMLParagraphElement>(null)
  useEffect(() => {
    if (!saving && saveError && headerSubmission.current) {
      headerSubmission.current = false
      errorMessage.current?.focus()
    }
  }, [saveError, saving])

  const disabledReason = canEdit ? busyReason : t(archived ? 'ui:unarchiveToSave' : 'ui:projectEditPermissionRequired')
  // Without unsaved edits, everything on screen is stored, so an earlier failure is settled.
  const error = dirty ? saveError : undefined
  const state = useSaveState({ dirty, saving, failed: Boolean(saveError), persisted })
  const save = {
    formId, dirty, saving, persisted, disabledReason, readOnly: !canEdit, descriptionId: disabledReason ? disabledReasonId : statusId,
  }
  const nextLabel = next && t('ui:nextWorkspaceAction', { action: next.label })
  // Prerequisites ask for a change, which read-only users cannot make.
  const nextReason = next && !saving && (busyReason ?? (dirty ? t('ui:saveToContinue') : canEdit ? next.disabledReason : undefined))
  // While saving, the status is the reason.
  const message = saving ? undefined : nextReason || hint
  const nextReasonId = saving ? save.descriptionId : message === disabledReason ? disabledReasonId : reasonId

  return (
    <>
      <UnsavedChangesGuard formId={formId} dirty={dirty} saving={saving} failed={Boolean(saveError)}
        canSave={!disabledReason} onSave={onSave} errorMessage={errorMessage} />
      {header && createPortal(<SaveButton {...save} inHeader onClick={() => { headerSubmission.current = true }} />, header)}
      <div className="grid gap-2 border-t pt-3">
        <div className="flex flex-wrap items-center gap-2">
          <SaveButton {...save} onClick={() => { headerSubmission.current = false }} />
          {next && (saving || nextReason ? (
            <Button type="button" variant="outline" aria-describedby={nextReasonId} disabled>
              {nextLabel}<ArrowRight aria-hidden="true" />
            </Button>
          ) : (
            <Button variant="outline" asChild>
              <Link to={{ pathname: next.path, search }}>{nextLabel}<ArrowRight aria-hidden="true" /></Link>
            </Button>
          ))}
          {canEdit && trailing}
        </div>
        {disabledReason
          ? <p id={disabledReasonId} className="text-xs text-muted-foreground">{disabledReason}</p>
          : <FormSaveStatus id={statusId} state={state} />}
        {message && message !== disabledReason && <p id={reasonId} className="text-xs text-muted-foreground">{message}</p>}
        {error && <p ref={errorMessage} role="alert" tabIndex={-1} className="scroll-m-3 text-sm text-destructive">{error}</p>}
      </div>
    </>
  )
}
