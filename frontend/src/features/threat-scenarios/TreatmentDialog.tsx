import { useId, useState, type FormEvent } from 'react'
import { useTranslation } from 'react-i18next'
import { showToast } from '@/components/toast/showToast'
import { Button } from '@/components/ui/button'
import { Checkbox } from '@/components/ui/checkbox'
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from '@/components/ui/dialog'
import { Label } from '@/components/ui/label'
import { Textarea } from '@/components/ui/textarea'
import { cn } from '@/lib/utils'
import type { TreatmentDecision, TreatmentOption } from '../../api/models/threatScenario'
import { useDecideRisks, useUpdateTreatmentDecision } from '../../api/queries/treatment'
import { isVersionConflict } from '../../api/versions'
import { TreatedRisk } from './TreatedRisk'
import { TREATMENT_OPTIONS, type RiskToTreat } from './treatmentView'

export interface TreatmentTask {
  /** The decision to change, as shown when the dialog opened; without one a new decision is made. */
  decision?: TreatmentDecision
  /** Risks the decision can be made for. */
  risks: RiskToTreat[]
  /** Ids of the risks that are chosen at first. */
  selected: string[]
}

interface TreatmentDialogProps extends TreatmentTask {
  projectId: string
  threatScenarioId: string
  onClose: () => void
  returnFocus: () => void
}

/** Decides how risks are treated: for which of them, with which option and why. */
export function TreatmentDialog({ projectId, threatScenarioId, decision: initialDecision, risks: initialRisks, selected: initialSelected, onClose, returnFocus }: TreatmentDialogProps) {
  const { t } = useTranslation()
  const id = useId()
  // Becomes the stored decision when a retry finds it with other values than the draft.
  const [decision, setDecision] = useState(initialDecision)
  const [storedMeanwhile, setStoredMeanwhile] = useState(false)
  const [risks, setRisks] = useState(initialRisks)
  const [selected, setSelected] = useState(initialSelected)
  const [option, setOption] = useState<TreatmentOption | undefined>(decision?.treatment_option)
  const [rationale, setRationale] = useState(decision?.decision_rationale ?? '')
  const [submitted, setSubmitted] = useState(false)
  const decide = useDecideRisks(projectId, threatScenarioId)
  const update = useUpdateTreatmentDecision(projectId, threatScenarioId)
  const pending = decide.isPending || update.isPending
  const error = decide.error ?? update.error

  const needsClaim = TREATMENT_OPTIONS.find(({ value }) => value === option)?.needsClaim ?? false
  // Deciding twice for the same option says nothing new.
  const taken = new Set(risks.filter((risk) => selected.includes(risk.id)).flatMap((risk) => risk.decisions).filter((other) => other.id !== decision?.id).map((other) => other.treatment_option))
  // The option of a decision can be taken on the risk it is assigned to; one that stays on its risk can still be edited.
  const duplicate = option !== undefined && taken.has(option) && selected[0] !== decision?.risk_value_id
  // A decision without a risk can stay without one, e.g. if it was made for the whole threat scenario.
  const errors = submitted && {
    risks: !decision && selected.length === 0,
    option: !option || duplicate,
    rationale: needsClaim && !rationale.trim(),
  }

  function finish() {
    showToast({ tone: 'success', title: t('feedback.treatmentSaved') })
    onClose()
  }

  /** Shows a decision that was stored with other values, to be changed only by saving it explicitly. */
  function edit(stored: TreatmentDecision) {
    setDecision(stored)
    setRisks((current) => current.filter((risk) => risk.id === stored.risk_value_id))
    setSelected(stored.risk_value_id ? [stored.risk_value_id] : [])
    setOption(stored.treatment_option)
    setRationale(stored.decision_rationale ?? '')
    setSubmitted(false)
    setStoredMeanwhile(true)
  }

  function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault()
    setSubmitted(true)
    if (pending || !option || duplicate || (!decision && selected.length === 0) || (needsClaim && !rationale.trim())) return
    const body = {
      treatment_option: option,
      // A claim that was recorded for another option is kept as long as the option stays.
      is_cybersecurity_claim: needsClaim || (option === decision?.treatment_option && Boolean(decision.is_cybersecurity_claim)),
      decision_rationale: rationale.trim() || null,
    }
    if (decision) return update.mutate({ decision, body: { ...body, risk_value_id: selected[0] ?? null } }, { onSuccess: finish })
    const decided = new Set<string>()
    decide.mutate({
      ...body,
      riskValueIds: selected,
      isRetry: decide.isError,
      onDecided: (riskId) => decided.add(riskId),
    }, {
      onSuccess: (differing) => {
        if (differing.length === 0) return finish()
        decide.reset()
        edit(differing[0])
      },
      // Trying again must not decide the risks twice that were saved before the failure.
      onError: () => {
        setSelected((current) => current.filter((riskId) => !decided.has(riskId)))
        setRisks((current) => current.filter((risk) => !decided.has(risk.id)))
      },
    })
  }

  return (
    <Dialog open onOpenChange={(open) => { if (!open && !pending) onClose() }}>
      <DialogContent className="max-h-[calc(100dvh-2rem)] grid-cols-1 overflow-y-auto sm:max-w-2xl" onCloseAutoFocus={(event) => { event.preventDefault(); returnFocus() }}>
        <DialogHeader>
          <DialogTitle>{t(decision ? 'ui:treatment.editTitle' : 'ui:treatment.decideTitle')}</DialogTitle>
          <DialogDescription>{t('ui:treatment.dialogDescription')}</DialogDescription>
        </DialogHeader>
        <form onSubmit={submit} noValidate className="grid min-w-0 gap-5">
          <fieldset disabled={pending} className="contents">
            <RiskChoice risks={risks} selected={selected} single={Boolean(decision)} onChange={setSelected} error={errors && errors.risks} />
            <div role="radiogroup" aria-labelledby={`${id}-option`} aria-describedby={errors && errors.option ? `${id}-option-error` : undefined} className="grid gap-2">
              <div className="flex flex-wrap items-baseline justify-between gap-x-3">
                <span id={`${id}-option`} className="text-sm font-medium">{t('ui:treatment.option')}</span>
                {errors && errors.option && <p id={`${id}-option-error`} role="alert" className="text-sm text-destructive">{t(duplicate ? 'ui:treatment.alreadyChosen' : 'ui:treatment.optionRequired')}</p>}
              </div>
              <div className="grid gap-2 sm:grid-cols-2">
                {TREATMENT_OPTIONS.map(({ value, icon: Icon }) => {
                  const checked = option === value
                  const disabled = taken.has(value) && !checked
                  return (
                    <label
                      key={value}
                      className={cn(
                        'relative flex cursor-pointer items-start gap-3 rounded-lg border p-3 transition-colors has-[:focus-visible]:ring-3 has-[:focus-visible]:ring-ring/50',
                        checked ? 'border-primary bg-primary/5' : 'border-input not-has-[:disabled]:hover:bg-muted',
                        disabled && 'cursor-default opacity-50',
                      )}
                    >
                      <input type="radio" name={`${id}-option`} value={value} checked={checked} disabled={disabled} onChange={() => setOption(value)} aria-describedby={`${id}-${value}`} aria-label={t(`ui:treatment.options.${value}.name`)} className="sr-only" />
                      <Icon aria-hidden="true" className={cn('mt-0.5 size-4 shrink-0', checked ? 'text-primary' : 'text-muted-foreground')} />
                      <span>
                        <span className="block text-sm font-medium">{t(`ui:treatment.options.${value}.name`)}</span>
                        <span id={`${id}-${value}`} className="mt-0.5 block text-xs text-muted-foreground">{t(disabled ? 'ui:treatment.alreadyChosen' : `ui:treatment.options.${value}.description`)}</span>
                      </span>
                    </label>
                  )
                })}
              </div>
            </div>
            <div className="grid gap-2">
              <Label htmlFor={`${id}-rationale`}>
                {t(needsClaim ? 'ui:treatment.claim' : 'ui:treatment.rationale')}
                {needsClaim ? <span aria-hidden="true"> *</span> : <span className="font-normal text-muted-foreground">{t('ui:treatment.optional')}</span>}
              </Label>
              <Textarea
                id={`${id}-rationale`}
                // Room for the longest example on narrow screens, so the field does not grow with it.
                className="min-h-26"
                value={rationale}
                onChange={(event) => setRationale(event.target.value)}
                placeholder={t(`ui:treatment.placeholders.${option ?? 'NONE'}`)}
                aria-required={needsClaim}
                aria-invalid={Boolean(errors && errors.rationale)}
                aria-describedby={`${id}-hint`}
              />
              {/* All texts share one grid cell, so the dialog keeps its size whichever of them is shown. */}
              <div className="grid text-xs *:col-start-1 *:row-start-1">
                {(['rationaleHint', 'claimHint', 'claimRequired'] as const).map((text) => {
                  const shown = text === (errors && errors.rationale ? 'claimRequired' : needsClaim ? 'claimHint' : 'rationaleHint')
                  const failed = text === 'claimRequired'
                  return (
                    <p key={text} id={shown ? `${id}-hint` : undefined} role={shown && failed ? 'alert' : undefined} className={cn(failed ? 'text-destructive' : 'text-muted-foreground', !shown && 'invisible')} aria-hidden={!shown}>
                      {t(`ui:treatment.${text}`)}
                    </p>
                  )
                })}
              </div>
            </div>
          </fieldset>
          {storedMeanwhile && !error && <output className="block text-sm text-muted-foreground">{t('ui:treatment.storedMeanwhile')}</output>}
          {error && <p role="alert" className="text-sm text-destructive">{t(isVersionConflict(error) ? 'ui:treatment.conflict' : 'ui:treatment.saveError')}</p>}
          <DialogFooter>
            <Button type="button" variant="outline" disabled={pending} onClick={onClose}>{t('ui:cancel')}</Button>
            <Button type="submit" disabled={pending}>{!decision && selected.length > 1 ? t('ui:treatment.saveFor', { count: selected.length }) : t('ui:save')}</Button>
          </DialogFooter>
        </form>
      </DialogContent>
    </Dialog>
  )
}

interface RiskChoiceProps {
  risks: RiskToTreat[]
  selected: string[]
  /** An existing decision belongs to one risk; a new one can be made for several at once. */
  single: boolean
  onChange: (selected: string[]) => void
  error: boolean
}

/** The risks the decision is made for; only a text if there is nothing to choose. */
function RiskChoice({ risks, selected, single, onChange, error }: RiskChoiceProps) {
  const { t } = useTranslation()
  const id = useId()
  if (risks.length === 0) return null
  const fixed = risks.length === 1 && selected.length === 1
  const all = selected.length === risks.length
  return (
    <div role={fixed ? undefined : single ? 'radiogroup' : 'group'} aria-labelledby={`${id}-label`} className="grid gap-2">
      <div className="flex min-h-6 items-center justify-between gap-2">
        <span id={`${id}-label`} className="text-sm font-medium">{t(fixed ? 'ui:risk' : 'ui:treatment.appliesTo')}</span>
        {!single && !fixed && (
          <Button type="button" variant="ghost" size="xs" className="text-muted-foreground" onClick={() => onChange(all ? [] : risks.map((risk) => risk.id))}>
            {t(all ? 'ui:treatment.selectNone' : 'ui:treatment.selectAll')}
          </Button>
        )}
      </div>
      <ul className="max-h-56 divide-y overflow-y-auto rounded-lg border">
        {risks.map((risk) => {
          const checked = selected.includes(risk.id)
          if (fixed) return <li key={risk.id} className="px-3 py-2"><TreatedRisk risk={risk} /></li>
          return (
            <li key={risk.id}>
              <label className="flex cursor-pointer items-start gap-3 px-3 py-2 hover:bg-muted/50">
                <span className="flex h-6 items-center">
                  {single
                    ? <input type="radio" name={id} checked={checked} onChange={() => onChange([risk.id])} className="size-4 accent-primary" />
                    : <Checkbox checked={checked} onCheckedChange={(next) => onChange(next === true ? [...selected, risk.id] : selected.filter((entry) => entry !== risk.id))} />}
                </span>
                <TreatedRisk risk={risk} />
              </label>
            </li>
          )
        })}
      </ul>
      {error && <p role="alert" className="text-sm text-destructive">{t('ui:treatment.riskRequired')}</p>}
    </div>
  )
}
