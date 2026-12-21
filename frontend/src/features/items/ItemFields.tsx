import { CircleQuestionMark } from 'lucide-react'
import { Fragment } from 'react'
import { useTranslation } from 'react-i18next'
import { Button } from '@/components/ui/button'
import { RequiredMark } from '@/components/ui/label'
import { Popover, PopoverContent, PopoverHeader, PopoverTitle, PopoverTrigger } from '@/components/ui/popover'
import { RadioGroup, RadioGroupItem } from '@/components/ui/radio-group'
import type { ScopeType } from '../../api/models/item'
import { ChoiceCard } from '../workspace/ChoiceCard'
import { LIFECYCLE_PHASES, SCOPE_TYPES } from './itemOptions'

// Shared by the create dialog and the Definition tab, so both explain the choices in the same words.

interface ScopeTypeFieldProps {
  idPrefix: string
  /** Form field name of the choice, e.g. in the create dialog. */
  name: string
  value: ScopeType
  onChange: (scope: ScopeType) => void
}

/** Item and component side by side as cards, each with its explanation, so they can be compared before choosing. */
export function ScopeTypeField({ idPrefix, name, value, onChange }: ScopeTypeFieldProps) {
  const { t } = useTranslation()
  return (
    <div className="grid gap-2">
      <div className="flex items-center gap-1">
        {/* Names the radio group; a fieldset around it would announce the same name a second time. */}
        <span id={`${idPrefix}-scope-label`} className="flex items-center gap-1 text-sm font-medium">
          {t('ui:scopeType')}
          <RequiredMark />
        </span>
        {/* Outside the label, so the group's name stays "Scope type". One example for both, as it shows the difference. */}
        <Popover>
          <PopoverTrigger asChild>
            <Button type="button" variant="ghost" size="icon-xs" aria-label={t('ui:scopeExampleLabel')} className="text-muted-foreground">
              <CircleQuestionMark aria-hidden="true" />
            </Button>
          </PopoverTrigger>
          <PopoverContent align="start" className="w-80">
            <PopoverHeader>
              <PopoverTitle>{t('ui:scopeExampleTitle')}</PopoverTitle>
            </PopoverHeader>
            {/* The same names as on the cards, so the example reads as one of each. */}
            <dl className="grid grid-cols-[auto_minmax(0,1fr)] gap-x-3 gap-y-1.5 text-xs">
              {SCOPE_TYPES.map((scope) => (
                <Fragment key={scope.value}>
                  <dt className="font-medium">{t(scope.label)}</dt>
                  <dd className="text-muted-foreground">{t(scope.example)}</dd>
                </Fragment>
              ))}
            </dl>
          </PopoverContent>
        </Popover>
      </div>
      <RadioGroup
        name={name}
        value={value}
        required
        onValueChange={(scope) => onChange(scope as ScopeType)}
        aria-labelledby={`${idPrefix}-scope-label`}
        className="gap-3 sm:grid-cols-2"
      >
        {SCOPE_TYPES.map((scope) => {
          const id = `${idPrefix}-scope-${scope.value}`
          return (
            <ChoiceCard
              key={scope.value}
              controlId={id}
              title={t(scope.label)}
              reference={scope.reference}
              hint={t(scope.hint)}
              hintId={`${id}-hint`}
              control={<RadioGroupItem id={id} value={scope.value} aria-describedby={`${id}-hint`} />}
            />
          )
        })}
      </RadioGroup>
    </div>
  )
}

/** Explains the selected phase, or the field if none or a phase that is not offered (e.g. from an import) is set. */
export function LifecyclePhaseHint({ id, phase }: { id: string; phase: string }) {
  const { t } = useTranslation()
  const selected = LIFECYCLE_PHASES.find(({ value }) => value === phase)
  return <p id={id} className="text-xs text-muted-foreground">{t(selected?.hint ?? 'ui:lifecyclePhaseHint')}</p>
}
