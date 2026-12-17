import { useActionToast } from '@/components/toast/useActionToast'
import { useTranslation } from 'react-i18next'
import { useId, useRef, useState, type FormEvent, type ReactNode } from 'react'
import { ListTree } from 'lucide-react'
import { useNavigate } from 'react-router-dom'
import { Button } from '@/components/ui/button'
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from '@/components/ui/dialog'
import { Input } from '@/components/ui/input'
import { Label, RequiredFieldsHint } from '@/components/ui/label'
import type { EntityType } from '../../api/models/tree'
import { EntityIconTile } from './EntityIconTile'

export interface CreatedElement {
  name: string
  path: string
}

interface CreateElementDialogProps {
  /** Explained below the title. */
  type: EntityType
  title: string
  /** Shown where the page does not name the project, i.e. in the project list. */
  projectName?: string
  open: boolean
  onOpenChange: (open: boolean) => void
  /** Gets the focus back on close; opened from a menu, the dialog would otherwise drop it after Cancel. */
  returnFocusTo?: HTMLButtonElement | null
  /** Name to start with, e.g. typed into a search before. */
  initialName?: string
  namePlaceholder: string
  nameMaxLength?: number
  /** Where the new element shows up, e.g. in the tree. */
  hint: string
  /** Shown when `onCreate` rejects. */
  errorMessage: string
  /** Keeps the name and the other fields as they are, e.g. when the element exists and only a later step is retried. */
  locked?: boolean
  /** Creates the element with the trimmed name; resolves to undefined if the other fields are invalid. */
  onCreate: (name: string, form: HTMLFormElement) => Promise<CreatedElement | undefined>
  /** Resets the other fields after "Create & add another" and on close. */
  onReset?: () => void
  /** Follows the typed name, e.g. to point out similar existing elements. */
  onNameChange?: (name: string) => void
  /** Fields below the name. */
  children?: ReactNode
}

/**
 * "+ New → …" dialog (interactive wireframe) with the name, "Create & add another" and "Create & open";
 * opens on top of the current page, no own route.
 */
export function CreateElementDialog({
  type,
  title,
  projectName,
  open,
  onOpenChange,
  returnFocusTo,
  initialName = '',
  namePlaceholder,
  nameMaxLength,
  hint,
  errorMessage,
  locked = false,
  onCreate,
  onReset,
  onNameChange,
  children,
}: CreateElementDialogProps) {
  const { t } = useTranslation()
  const notify = useActionToast()
  const id = useId()
  const navigate = useNavigate()
  const [name, setName] = useState(initialName)
  const [nameError, setNameError] = useState<string>()
  const [created, setCreated] = useState<string>()
  const [pending, setPending] = useState(false)
  const [failed, setFailed] = useState(false)
  const formRef = useRef<HTMLFormElement>(null)
  // Set by "Create & add another"; Enter and "Create & open" submit without it.
  const addAnother = useRef(false)

  function reset() {
    setName('')
    onNameChange?.('')
    setNameError(undefined)
    setFailed(false)
    onReset?.()
  }

  function close() {
    reset()
    setCreated(undefined)
    onOpenChange(false)
  }

  function handleOpenChange(next: boolean) {
    // Closing while the request runs would drop its navigation and invite a duplicate create.
    if (!next && pending) return
    if (next) onOpenChange(true)
    else close()
  }

  async function handleSubmit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault()
    const another = addAnother.current
    addAnother.current = false
    if (pending) return
    const trimmed = name.trim()
    if (!trimmed) {
      setNameError('ui:nameRequired')
      return
    }
    setPending(true)
    setFailed(false)
    try {
      const element = await onCreate(trimmed, event.currentTarget)
      if (!element) return
      if (another) {
        reset()
        setCreated(element.name)
      } else {
        notify({ tone: 'success', title: t('feedback.elementCreated', { name: element.name }) })
        close()
        navigate(element.path)
      }
    } catch {
      setFailed(true)
    } finally {
      setPending(false)
    }
  }

  return (
    <Dialog open={open} onOpenChange={handleOpenChange}>
      <DialogContent
        className="max-h-[calc(100dvh-2rem)] overflow-y-auto sm:max-w-xl"
        onCloseAutoFocus={(event) => {
          if (returnFocusTo?.isConnected) {
            event.preventDefault()
            returnFocusTo.focus()
          }
        }}
      >
        <form ref={formRef} onSubmit={handleSubmit} noValidate className="grid gap-4">
          <DialogHeader className="-mx-4 flex-row items-start gap-3 border-b px-4 pr-12 pb-4">
            <EntityIconTile type={type} className="size-10" />
            <div className="grid min-w-0 gap-1.5">
              <DialogTitle>{title}</DialogTitle>
              <DialogDescription>
                {t(`entityDescriptions.${type}`)}{' '}
                {projectName && <span className="mt-1.5 block text-xs">{t('ui:inProject', { name: projectName })}</span>}
              </DialogDescription>
            </div>
          </DialogHeader>
          <div className="grid gap-2">
            <Label htmlFor={`${id}-name`} required>{t('ui:name')}</Label>
            <Input
              id={`${id}-name`}
              value={name}
              required
              maxLength={nameMaxLength}
              readOnly={locked}
              placeholder={namePlaceholder}
              onChange={(event) => {
                setName(event.target.value)
                onNameChange?.(event.target.value)
                setNameError(undefined)
                setCreated(undefined)
              }}
              aria-invalid={Boolean(nameError)}
              aria-describedby={nameError ? `${id}-name-error` : undefined}
            />
            {nameError && (
              <p id={`${id}-name-error`} role="alert" className="text-sm text-destructive">
                {t(nameError)}
              </p>
            )}
          </div>
          <fieldset disabled={locked} className="contents">
            {children}
          </fieldset>
          <RequiredFieldsHint />
          <p className="flex items-start gap-2 rounded-lg bg-muted px-3 py-2 text-xs text-muted-foreground">
            <ListTree aria-hidden="true" className="size-3.5 shrink-0" />
            {hint}
          </p>
          {failed && (
            <p role="alert" className="text-sm text-destructive">
              {errorMessage}
            </p>
          )}
          <DialogFooter className="items-stretch sm:flex-wrap sm:items-center">
            <output className="w-full text-sm text-muted-foreground">{created && t('ui:created', { name: created })}</output>
            <Button type="button" variant="ghost" disabled={pending} onClick={() => handleOpenChange(false)}>
              {t('ui:cancel')}
            </Button>
            <Button
              type="button"
              variant="outline"
              aria-disabled={pending}
              onClick={() => {
                if (pending) return
                addAnother.current = true
                formRef.current?.requestSubmit()
              }}
            >
              {t('ui:createAnother')}
            </Button>
            {/* aria-disabled instead of disabled keeps the focus on the button while the request runs. */}
            <Button type="submit" aria-disabled={pending}>
              {t('ui:createOpen')}
            </Button>
          </DialogFooter>
        </form>
      </DialogContent>
    </Dialog>
  )
}
