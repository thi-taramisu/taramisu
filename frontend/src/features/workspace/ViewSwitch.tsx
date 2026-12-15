import type { LucideIcon } from 'lucide-react'
import { useTranslation } from 'react-i18next'
import { useSearchParams } from 'react-router-dom'
import { Button } from '@/components/ui/button'

/** Switches an element page between its form tabs and the relation graph (`?view=graph`). */
export function ViewSwitch() {
  const { t } = useTranslation()
  const [searchParams, setSearchParams] = useSearchParams()
  const graph = searchParams.get('view') === 'graph'

  function show(nextGraph: boolean) {
    const next = new URLSearchParams(searchParams)
    if (nextGraph) next.set('view', 'graph')
    else next.delete('view')
    setSearchParams(next)
  }

  return (
    <ViewOptions
      options={[[false, t('navigation.details')], [true, t('navigation.graph')]]}
      value={graph}
      onChange={show}
    />
  )
}

export function ViewOptions({ options, value, onChange }: {
  options: [value: boolean, label: string, compactIcon?: LucideIcon][]
  value: boolean
  onChange: (value: boolean) => void
}) {
  const { t } = useTranslation()
  return (
    <fieldset className="flex shrink-0 rounded-lg border bg-background p-px">
      <legend className="sr-only">{t('navigation.view')}</legend>
      {options.map(([option, label, Icon]) => (
        <Button key={label} type="button" size="sm" className="h-6 pointer-coarse:h-8"
          variant={option === value ? 'secondary' : 'ghost'} aria-pressed={option === value} onClick={() => onChange(option)}>
          {Icon && <Icon aria-hidden="true" className="@4xl:hidden" />}
          <span className={Icon ? '@max-4xl:sr-only' : undefined}>{label}</span>
        </Button>
      ))}
    </fieldset>
  )
}
