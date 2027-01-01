import { useTranslation } from 'react-i18next'
import { cn } from 'cn'
import type { SaveState } from './saveState'

const LABELS = {
  unchanged: 'ui:noUnsavedChanges',
  unsaved: 'ui:unsavedEdits',
  saving: 'ui:savingChanges',
  saved: 'ui:allChangesSaved',
  failed: 'ui:saveFailed',
} as const satisfies Record<SaveState, string>

/** Announces edits and a running save; the toast announces a success and the alert below the actions a failure. */
export function FormSaveStatus({ id, state }: { id: string; state: SaveState }) {
  const { t } = useTranslation()
  return (
    <output className={cn('text-sm text-muted-foreground', state === 'unsaved' && 'text-foreground', state === 'failed' && 'text-destructive')}>
      <span id={id} aria-hidden={state === 'saved' || state === 'failed' || undefined}>{t(LABELS[state])}</span>
    </output>
  )
}
