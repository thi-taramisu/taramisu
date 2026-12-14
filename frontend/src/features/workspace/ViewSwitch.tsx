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
    <fieldset className="flex shrink-0 rounded-lg border p-0.5">
      <legend className="sr-only">{t('navigation.view')}</legend>
      {([[false, 'navigation.details'], [true, 'navigation.graph']] as const).map(([value, label]) => (
        <Button key={label} type="button" size="sm" variant={graph === value ? 'secondary' : 'ghost'} aria-pressed={graph === value} onClick={() => show(value)}>
          {t(label)}
        </Button>
      ))}
    </fieldset>
  )
}
