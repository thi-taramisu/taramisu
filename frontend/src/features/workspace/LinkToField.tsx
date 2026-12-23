import { useTranslation } from 'react-i18next'
import { useId, type ReactNode } from 'react'
import { Plus, X } from 'lucide-react'
import { Button } from '@/components/ui/button'
import type { EntityRef } from '../../api/models/tree'
import { EntityPicker } from './EntityPicker'
import { formatEntityId } from './entities'

interface LinkToFieldProps<T extends EntityRef> {
  /** Translated sentence-internal name, e.g. "asset" in English or "Asset" in German. */
  elementLabel: string
  heading?: string
  linked: { element: T; details?: ReactNode }[]
  /** Elements that can still be linked. */
  candidates: T[]
  disabled?: boolean
  loading?: string
  loadError?: string
  onAdd: (element: T) => void
  onRemove: (element: T) => void
  error?: string
}

/** "Link to" part of the create dialogs (interactive wireframe): the linked elements as chips and "+ Add …". */
export function LinkToField<T extends EntityRef>({ elementLabel, heading, linked, candidates, disabled, loading, loadError, onAdd, onRemove, error }: LinkToFieldProps<T>) {
  const { t } = useTranslation()
  const errorId = useId()
  return (
    <fieldset className="grid min-w-0 gap-2 rounded-lg border border-input bg-muted/70 p-3" aria-describedby={error ? errorId : undefined}>
      <legend className="px-1 text-sm font-semibold">{heading ?? t('ui:linkTo')}</legend>
      {linked.length > 0 && (
        <ul className="grid justify-items-start gap-2">
          {linked.map(({ element, details }) => (
            <li key={element.id} className="flex min-w-0 max-w-full flex-wrap items-center gap-2 rounded-lg border bg-background py-1 pr-1 pl-3 text-sm">
              <span className="min-w-0 wrap-anywhere">
                <span className="whitespace-nowrap font-mono text-xs text-muted-foreground">{formatEntityId(element.code)}</span> {element.name}
              </span>
              {details}
              <Button
                type="button"
                variant="ghost"
                size="icon-xs"
                className="rounded-full"
                aria-label={t('ui:removeNamed', { name: `${formatEntityId(element.code)} ${element.name}` })}
                onClick={() => onRemove(element)}
              >
                <X aria-hidden="true" />
              </Button>
            </li>
          ))}
        </ul>
      )}
      <EntityPicker
        label={t('ui:addElement', { element: elementLabel })}
        options={candidates}
        loading={loading}
        loadError={loadError}
        empty={t('ui:noAvailableElements')}
        onSelect={onAdd}
        trigger={(
          <Button type="button" variant="outline" size="sm" className="justify-self-start border-input bg-background text-primary hover:border-ring hover:bg-accent hover:text-accent-foreground focus-visible:border-ring" disabled={disabled}>
            <Plus aria-hidden="true" />
            {t('ui:addElement', { element: elementLabel })}
          </Button>
        )}
      />
      {error && (
        <p id={errorId} role="alert" className="text-sm text-destructive">
          {error}
        </p>
      )}
    </fieldset>
  )
}
