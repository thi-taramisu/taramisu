import { useId } from 'react'
import { useTranslation } from 'react-i18next'
import { DropdownMenuItem } from '@/components/ui/dropdown-menu'
import type { EntityType } from '../../api/models/tree'
import { EntityIconTile } from './EntityIconTile'

/** Element type in the "+ New" menu with what it means. */
export function NewElementMenuItem({ type, onSelect }: { type: EntityType; onSelect: () => void }) {
  const { t } = useTranslation()
  const id = useId()
  return (
    // Named by the type alone, so screen readers announce the explanation after it.
    <DropdownMenuItem onSelect={onSelect} textValue={t(`entities.${type}`)} aria-labelledby={`${id}-name`} aria-describedby={`${id}-meaning`} className="gap-3 px-2 py-2">
      <EntityIconTile type={type} className="group-focus/dropdown-menu-item:bg-background" />
      <span className="min-w-0">
        <span id={`${id}-name`} className="block font-medium">{t(`entities.${type}`)}</span>
        <span id={`${id}-meaning`} className="mt-0.5 block text-xs text-muted-foreground">{t(`entityMeanings.${type}`)}</span>
      </span>
    </DropdownMenuItem>
  )
}
