import { useTranslation } from 'react-i18next'
import { RequiredMark } from '@/components/ui/label'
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
      {/* Names the radio group; a fieldset around it would announce the same name a second time. */}
      <span id={`${idPrefix}-scope-label`} className="flex items-center gap-1 text-sm font-medium">
        {t('ui:scopeType')}
        <RequiredMark />
      </span>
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
