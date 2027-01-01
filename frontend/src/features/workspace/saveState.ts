import { useState } from 'react'

export type SaveState = 'unchanged' | 'unsaved' | 'saving' | 'saved' | 'failed'

/** What the form actions say about the edits of a form. Edits made while a save runs count as unsaved after it. */
export function useSaveState({ dirty, saving, failed, persisted }: {
  dirty: boolean
  saving: boolean
  failed: boolean
  persisted: boolean
}): SaveState {
  const [wasSaving, setWasSaving] = useState(saving)
  const [savedHere, setSavedHere] = useState(false)
  if (saving !== wasSaving) {
    setWasSaving(saving)
    if (!saving && !failed) setSavedHere(true)
  }
  if (saving) return 'saving'
  if (dirty) return failed ? 'failed' : 'unsaved'
  // Without a stored record there is nothing that was saved, e.g. after deleting a rating.
  return savedHere && persisted ? 'saved' : 'unchanged'
}
