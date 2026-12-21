import { useEffect, useId, useRef, useState, type KeyboardEvent, type ReactElement } from 'react'
import { useTranslation } from 'react-i18next'
import { Check, Search } from 'lucide-react'
import { Button } from '@/components/ui/button'
import { Input } from '@/components/ui/input'
import { Popover, PopoverContent, PopoverTrigger } from '@/components/ui/popover'
import { cn } from '@/lib/utils'
import { filterEntities, formatEntityId } from './entities'

const PAGE_SIZE = 50

interface EntityPickerProps<T> {
  label: string
  trigger: ReactElement
  options: T[]
  selectedId?: string
  required?: boolean
  loading?: string
  loadError?: string
  empty: string
  onSelect: (option: T) => void
}

/** Search all eligible elements, rendering long lists in batches inside the existing dialog. */
export function EntityPicker<T extends { id: string; name: string; code?: string }>({
  label, trigger, options, selectedId, required, loading, loadError, empty, onSelect,
}: EntityPickerProps<T>) {
  const { t } = useTranslation()
  const [open, setOpen] = useState(false)
  const [query, setQuery] = useState('')
  const [activeId, setActiveId] = useState<string>()
  const [limit, setLimit] = useState(PAGE_SIZE)
  const listId = useId()
  const inputRef = useRef<HTMLInputElement>(null)
  const listRef = useRef<HTMLDivElement>(null)
  const matches = filterEntities(options, query)
  const activeIndex = Math.max(0, matches.findIndex((option) => option.id === activeId))
  const active = matches[activeIndex]
  const visible = matches.slice(0, Math.max(limit, activeIndex + 1))
  const message = loading ?? loadError ?? (matches.length ? undefined : query.trim() ? t('ui:noMatchingElements') : empty)
  const showOptions = !loading && !loadError

  useEffect(() => {
    if (open && active) listRef.current?.querySelector('[data-active="true"]')?.scrollIntoView?.({ block: 'nearest' })
  }, [open, active])

  function changeOpen(next: boolean) {
    setOpen(next)
    if (next) {
      setQuery('')
      setActiveId(selectedId)
      setLimit(PAGE_SIZE)
    }
  }

  function select(option: T) {
    setOpen(false)
    onSelect(option)
  }

  function handleKeyDown(event: KeyboardEvent<HTMLInputElement>) {
    if (event.nativeEvent.isComposing) return
    // Enter belongs to the picker, even when there are no matches.
    if (event.key === 'Enter') {
      event.preventDefault()
      if (showOptions && active) select(active)
    } else if (showOptions && active && (event.key === 'ArrowDown' || event.key === 'ArrowUp')) {
      event.preventDefault()
      const next = Math.min(matches.length - 1, Math.max(0, activeIndex + (event.key === 'ArrowDown' ? 1 : -1)))
      setActiveId(matches[next].id)
      setLimit((current) => Math.max(current, Math.ceil((next + 1) / PAGE_SIZE) * PAGE_SIZE))
    }
  }

  return (
    <Popover open={open} onOpenChange={changeOpen}>
      <PopoverTrigger asChild>{trigger}</PopoverTrigger>
      <PopoverContent
        aria-label={label}
        align="start"
        collisionPadding={12}
        className="max-h-(--radix-popover-content-available-height) w-[max(20rem,var(--radix-popover-trigger-width))] max-w-[calc(100vw-1.5rem)] gap-0 overflow-hidden border border-input p-0 ring-0"
        onOpenAutoFocus={(event) => {
          event.preventDefault()
          inputRef.current?.focus()
        }}
      >
        <div className="relative shrink-0 border-b p-2">
          <Search aria-hidden="true" className="pointer-events-none absolute top-1/2 left-4 size-4 -translate-y-1/2 text-muted-foreground" />
          <Input
            ref={inputRef}
            // eslint-disable-next-line jsx-a11y/prefer-tag-over-role -- Editable combobox with a separate listbox.
            role="combobox"
            aria-label={t('ui:searchElementsByNameOrId')}
            aria-autocomplete="list"
            aria-expanded={open}
            aria-required={required}
            aria-controls={listId}
            aria-activedescendant={showOptions && active ? `${listId}-${activeIndex}` : undefined}
            placeholder={t('ui:searchElementsByNameOrId')}
            autoComplete="off"
            spellCheck={false}
            value={query}
            className="pl-8"
            onChange={(event) => {
              setQuery(event.target.value)
              setActiveId(undefined)
              setLimit(PAGE_SIZE)
            }}
            onKeyDown={handleKeyDown}
          />
        </div>
        {/* eslint-disable-next-line jsx-a11y/prefer-tag-over-role -- Listbox keeps focus in the search input. */}
        <div ref={listRef} role="listbox" id={listId} aria-label={label} aria-busy={Boolean(loading)} className="max-h-60 min-h-0 overflow-y-auto overscroll-contain p-1">
          {showOptions && visible.map((option, index) => {
            const selected = option.id === selectedId
            const highlighted = option.id === active?.id
            return (
              <button
                key={option.id}
                id={`${listId}-${index}`}
                type="button"
                // eslint-disable-next-line jsx-a11y/prefer-tag-over-role -- Options show a code and name and retain input focus.
                role="option"
                tabIndex={-1}
                aria-selected={selected}
                data-active={highlighted}
                className={cn(
                  'flex w-full items-baseline gap-2 rounded-md px-2 py-2 text-left text-sm',
                  highlighted && 'bg-accent text-accent-foreground outline -outline-offset-1 outline-ring',
                )}
                onPointerMove={() => setActiveId(option.id)}
                onMouseDown={(event) => event.preventDefault()}
                onClick={() => select(option)}
              >
                {option.code && <span className="shrink-0 whitespace-nowrap font-mono text-xs text-muted-foreground">{formatEntityId(option.code)}</span>}{' '}
                <span className="min-w-0 flex-1 wrap-anywhere">{option.name}</span>
                {selected && <Check aria-hidden="true" className="size-4 shrink-0 self-center" />}
              </button>
            )
          })}
        </div>
        {message && <p role={loadError ? 'alert' : 'status'} className="px-3 py-2 text-sm text-muted-foreground">{message}</p>}
        {showOptions && visible.length < matches.length && (
          <div className="shrink-0 border-t p-1">
            <Button type="button" variant="ghost" size="sm" className="w-full" onClick={() => {
              setLimit((current) => Math.max(current, visible.length) + PAGE_SIZE)
              inputRef.current?.focus()
            }}>{t('ui:showMoreElements')}</Button>
          </div>
        )}
      </PopoverContent>
    </Popover>
  )
}
