import { useTranslation } from 'react-i18next'
import { useId } from 'react'
import { ChevronDown } from 'lucide-react'
import { Button } from '@/components/ui/button'
import { Label } from '@/components/ui/label'
import { useProjectItems } from '../../api/queries/items'
import { EntityPicker } from './EntityPicker'
import { entityTitle } from './entities'

interface ItemSelectFieldProps {
  projectId: string
  value: string
  /** The owning item is fixed, e.g. when the new element is linked to an element of that item. */
  locked?: boolean
  onChange: (itemId: string) => void
  /** Translated error shown at the field, e.g. when there is no item to choose. */
  error?: string
}

/** "Item" field of the create dialogs: the item the new element belongs to. */
export function ItemSelectField({ projectId, value, locked = false, onChange, error }: ItemSelectFieldProps) {
  const { t } = useTranslation()
  const id = useId()
  const query = useProjectItems(projectId)
  const options = (query.data ?? []).map((item) => ({ id: item.id, name: item.name, code: item.display_id }))
  const selected = options.find((item) => item.id === value)
  const label = t('entities.items')
  const selection = selected ? entityTitle(selected) : t('ui:selectOwningItem')
  const loadError = query.isError && !query.data ? t('ui:loadItemsError') : undefined
  const loading = query.isPending ? t('ui:itemsLoading') : undefined
  return (
    <div className="grid min-w-0 gap-2">
      <Label htmlFor={id} required>{label}</Label>
      <EntityPicker
        label={label}
        options={options}
        selectedId={value}
        required
        loading={loading}
        loadError={loadError}
        empty={t('ui:itemRequired')}
        onSelect={(item) => { if (item.id !== value) onChange(item.id) }}
        trigger={(
          <Button
            id={id}
            type="button"
            variant="outline"
            className="min-w-0 justify-between border-input font-normal"
            disabled={locked}
            aria-invalid={Boolean(error)}
            aria-describedby={error ? `${id}-error` : `${id}-value ${id}-required`}
          >
            <span id={`${id}-value`} className="min-w-0 truncate" title={selection}>{selection}</span>
            <ChevronDown aria-hidden="true" className="text-muted-foreground" />
          </Button>
        )}
      />
      <span id={`${id}-required`} className="sr-only">{t('ui:requiredField')}</span>
      {error && (
        <p id={`${id}-error`} role="alert" className="text-sm text-destructive">
          {error}
        </p>
      )}
    </div>
  )
}
