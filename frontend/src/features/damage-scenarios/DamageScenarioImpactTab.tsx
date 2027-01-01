import { showToast } from '@/components/toast/showToast'
import { FormSkeleton } from '@/components/loading/ContentSkeletons'
import { isVersionConflict } from '../../api/versions'
import { useTranslation } from 'react-i18next'
import { useId, useState, type FormEvent } from 'react'
import { ChevronDown, Eraser, MessageSquareText } from 'lucide-react'
import { useParams } from 'react-router-dom'
import { Button } from '@/components/ui/button'
import { Collapsible, CollapsibleContent, CollapsibleTrigger } from '@/components/ui/collapsible'
import { RequiredMark } from '@/components/ui/label'
import { Textarea } from '@/components/ui/textarea'
import { cn } from '@/lib/utils'
import type { ImpactCategory, ImpactRating, ImpactRatingValue } from '../../api/models/damageScenario'
import { useImpactRatings, useUpdateImpactRatings } from '../../api/queries/items'
import { useProjectAccess } from '../../api/queries/projects'
import { entityPath } from '../workspace/entities'
import { WorkspaceFormActions } from '../workspace/WorkspaceFormActions'
import { IMPACT_CATEGORIES, IMPACT_CLASSES, IMPACT_SCALE } from './impactScale'

interface RatingOption {
  value: ImpactRatingValue
  label: string
}

// Not a level of the scale, so it is shown apart from it.
const OMITTED: RatingOption = { value: 'OMITTED', label: 'ui:omitted' }

interface CategoryValues {
  version?: number
  rating: ImpactRatingValue | null
  rationale: string
  /** Not editable for now; kept so saving does not reset the stored flag. */
  reusedFromFunctionalSafety: boolean
}

type FormValues = Record<ImpactCategory, CategoryValues>

function toValues(ratings: ImpactRating[]): FormValues {
  return Object.fromEntries(
    IMPACT_CATEGORIES.map(({ value }) => {
      const rating = ratings.find((r) => r.impact_category === value)
      return [
        value,
        {
          version: rating?.version,
          rating: rating?.rating_value ?? null,
          rationale: rating?.omission_or_rating_rationale ?? '',
          reusedFromFunctionalSafety: rating?.reused_from_functional_safety ?? false,
        },
      ]
    }),
  ) as FormValues
}

type FormErrors = Partial<Record<ImpactCategory, string>>

/** A category can only be omitted with a rationale and in favour of a rated category [PM-15-07]. */
function omissionErrors(values: FormValues): FormErrors {
  const rated = IMPACT_CATEGORIES.some(({ value }) => values[value].rating && values[value].rating !== 'OMITTED')
  const errors: FormErrors = {}
  for (const { value } of IMPACT_CATEGORIES) {
    if (values[value].rating !== 'OMITTED') continue
    if (!rated) errors[value] = 'ui:omitRequiresRating'
    else if (!values[value].rationale.trim()) errors[value] = 'ui:omitRequiresRationale'
  }
  return errors
}

/** Impact tab of a damage scenario: one rating per impact category S / F / O / P. */
export function DamageScenarioImpactTab() {
  const { t } = useTranslation()
  const { projectId = '', entityId = '' } = useParams()
  const { data: ratings, isError } = useImpactRatings(projectId, entityId)

  if (!ratings) {
    return isError ? (
      <p role="alert" className="text-sm text-destructive">
        {t('ui:loadImpactError')}
      </p>
    ) : (
      <FormSkeleton label={t('ui:loadingImpact')} fields={4} />
    )
  }
  // Remount on damage scenario change so the form starts from the saved values.
  return <ImpactForm key={entityId} projectId={projectId} damageScenarioId={entityId} ratings={ratings} />
}

function ImpactForm({ projectId, damageScenarioId, ratings }: { projectId: string; damageScenarioId: string; ratings: ImpactRating[] }) {
  const { t } = useTranslation()
  const id = useId()
  const [values, setValues] = useState(() => toValues(ratings))
  // Last saved state; kept here so a failed refetch cannot make the form dirty again.
  const [saved, setSaved] = useState(values)
  const [errors, setErrors] = useState<FormErrors>({})
  const update = useUpdateImpactRatings(projectId, damageScenarioId)
  const { canEdit, archived } = useProjectAccess(projectId)
  const [recovered, setRecovered] = useState<{ ratings: ImpactRating[]; error: Error }>()
  if (update.isError && !(isVersionConflict(update.error))
    && (recovered?.ratings !== ratings || recovered.error !== update.error)) {
    setRecovered({ ratings, error: update.error })
    // Recover persisted versions after partial saves while keeping the user's draft.
    const persisted = toValues(ratings)
    setSaved(persisted)
    setValues((current) => Object.fromEntries(IMPACT_CATEGORIES.map(({ value }) => [
      value, { ...current[value], version: persisted[value].version },
    ])) as FormValues)
  }

  const dirty = IMPACT_CATEGORIES.some(({ value }) =>
    (Object.keys(values[value]) as (keyof CategoryValues)[]).some((key) => values[value][key] !== saved[value][key]),
  )
  const rated = Object.values(saved).some(({ rating }) => rating && rating !== 'OMITTED')

  function change(category: ImpactCategory, patch: Partial<CategoryValues>) {
    setValues((prev) => ({ ...prev, [category]: { ...prev[category], ...patch } }))
    // Keeps Save disabled while a request runs; resetting would also drop its success callback.
    if (!update.isPending) update.reset()
    // A change in one category can resolve the error of another, e.g. rating it in favour of an omission.
    setErrors({})
  }

  async function save(): Promise<boolean> {
    if (!canEdit || !dirty || update.isPending) return false
    const nextErrors = omissionErrors(values)
    setErrors(nextErrors)
    if (Object.keys(nextErrors).length) return false
    return update.mutateAsync(
      IMPACT_CATEGORIES.map(({ value }) => ({
        impact_category: value,
        expectedVersion: values[value].version,
        rating_value: values[value].rating,
        is_omitted_by_pm_15_07: values[value].rating === 'OMITTED',
        omission_or_rating_rationale: values[value].rationale.trim() || null,
        reused_from_functional_safety: value === 'SAFETY' && values[value].reusedFromFunctionalSafety,
      })),
      {
        // Takes over the saved values only where nothing was edited while saving.
        onSuccess: (updated) => {
          showToast({ tone: 'success', title: t('feedback.impactSaved') })
          const persisted = toValues(updated)
          setValues((current) => current === values ? persisted : Object.fromEntries(IMPACT_CATEGORIES.map(({ value }) => [
            value, { ...current[value], version: persisted[value].version },
          ])) as FormValues)
          setSaved(toValues(updated))
        },
      },
    ).then(() => true, () => false)
  }

  function handleSubmit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault()
    void save()
  }

  // Container, so the rows lay out by the width of the form, not of the window.
  return (
    <form id={id} onSubmit={handleSubmit} noValidate className="@container grid max-w-3xl grid-cols-1 gap-4">
      <div className="striped-rows divide-y overflow-hidden rounded-lg border">
        {IMPACT_CATEGORIES.map((category) => (
          <ImpactCategoryRow
            key={category.value}
            category={category}
            values={values[category.value]}
            error={errors[category.value]}
            readOnly={!canEdit}
            onChange={(patch) => change(category.value, patch)}
          />
        ))}
      </div>
      <WorkspaceFormActions
        formId={id}
        access={{ canEdit, archived }}
        dirty={dirty}
        saving={update.isPending}
        onSave={save}
        persisted={Object.values(saved).some(({ rating }) => rating)}
        next={{
          path: `${entityPath(projectId, 'damage-scenarios', damageScenarioId)}/relations`,
          label: t('navigation.tabs.relations'),
          disabledReason: rated ? undefined : t('ui:rateImpactToContinue'),
        }}
        hint={rated ? t('ui:damageThreatNextHint') : undefined}
        saveError={update.isError ? t(isVersionConflict(update.error) ? 'ui:concurrentChange' : 'ui:partialRatingsError') : undefined}
      />
    </form>
  )
}

/** Joins the four levels to one block: stacked in a very narrow form, then two by two, then in one line. */
const SCALE_SEGMENT_CLASSES = [
  'rounded-t-md @2xs:rounded-tr-none @min-[34rem]:rounded-l-md',
  '-mt-px @2xs:mt-0 @2xs:-ml-px @2xs:rounded-tr-md @min-[34rem]:rounded-none',
  '-mt-px @2xs:rounded-bl-md @min-[34rem]:mt-0 @min-[34rem]:-ml-px @min-[34rem]:rounded-none',
  '-mt-px rounded-b-md @2xs:-ml-px @2xs:rounded-bl-none @min-[34rem]:mt-0 @min-[34rem]:rounded-r-md',
]

interface RatingSegmentProps {
  name: string
  option: RatingOption
  checked: boolean
  disabled: boolean
  onSelect: () => void
  className?: string
}

/** Radio styled as a segment; its width does not depend on the selection, so selecting or clearing a rating moves nothing. */
function RatingSegment({ name, option, checked, disabled, onSelect, className }: RatingSegmentProps) {
  const { t } = useTranslation()
  return (
    <label
      className={cn(
        'relative flex min-h-8 min-w-0 cursor-pointer items-center justify-center border py-1 text-center text-sm transition-colors has-[:disabled]:cursor-default',
        'has-[:focus-visible]:z-20 has-[:focus-visible]:ring-3 has-[:focus-visible]:ring-ring/50',
        checked
          ? `z-10 font-medium ${IMPACT_CLASSES[option.value]}`
          : 'border-input bg-background text-muted-foreground not-has-[:disabled]:hover:bg-muted not-has-[:disabled]:hover:text-foreground',
        className,
      )}
    >
      {/* Disabled ratings keep their colours, so a read-only project still shows them clearly. */}
      <input type="radio" name={name} value={option.value} checked={checked} disabled={disabled} onChange={onSelect} className="sr-only" />
      {/* The hidden copy reserves the width of the selected, bolder label. */}
      <span
        data-label={t(option.label)}
        className="px-1 text-xs leading-tight after:invisible after:block after:h-0 after:overflow-hidden after:font-medium after:content-[attr(data-label)] @md:text-sm"
      >
        {t(option.label)}
      </span>
    </label>
  )
}

interface ImpactCategoryRowProps {
  category: (typeof IMPACT_CATEGORIES)[number]
  values: CategoryValues
  error?: string
  /** Shows the rating and rationale without changing them; the rationale can still be opened. */
  readOnly: boolean
  onChange: (patch: Partial<CategoryValues>) => void
}

/** One impact category: the rating, and below it the rationale, collapsed to a preview until opened. */
function ImpactCategoryRow({ category, values, error, readOnly, onChange }: ImpactCategoryRowProps) {
  const { t } = useTranslation()
  const id = useId()
  const [open, setOpen] = useState(false)
  const { rating, rationale } = values
  // The rationale stays open while it shows an error.
  const expanded = open || Boolean(error)
  const name = `impact-${category.value}`

  function selectRating(value: ImpactRatingValue) {
    onChange({ rating: value })
    // An omission needs a justification, so the rationale opens with it.
    if (value === 'OMITTED') setOpen(true)
  }

  function clear() {
    onChange({ rating: null, rationale: '' })
    setOpen(false)
  }

  return (
    <div className="grid items-center gap-x-4 gap-y-1 px-4 py-3 @2xl:grid-cols-[7rem_1fr]">
      <span id={`${id}-label`} className="text-sm font-medium">
        {t(category.label)}
      </span>
      {/* Stacked levels take the full width, so the clear button moves below them. */}
      <div className="flex min-w-0 flex-wrap items-center gap-x-3 gap-y-1 @2xs:flex-nowrap">
        {/* In one line, tracks never get narrower than their label; a form too narrow for whole words uses more lines instead. */}
        <div
          role="radiogroup"
          aria-labelledby={`${id}-label`}
          className="grid min-w-0 flex-1 basis-full grid-cols-1 @2xs:basis-0 @2xs:grid-cols-2 @min-[34rem]:grid-cols-[repeat(5,minmax(max-content,6rem))]"
        >
          {IMPACT_SCALE.map((option, index) => (
            <RatingSegment
              key={option.value}
              name={name}
              option={option}
              checked={rating === option.value}
              disabled={readOnly}
              onSelect={() => selectRating(option.value)}
              className={SCALE_SEGMENT_CLASSES[index]}
            />
          ))}
          <RatingSegment
            name={name}
            option={OMITTED}
            checked={rating === OMITTED.value}
            disabled={readOnly}
            onSelect={() => selectRating(OMITTED.value)}
            className="mt-2 rounded-md @2xs:col-span-2 @min-[34rem]:col-span-1 @min-[34rem]:mt-0 @min-[34rem]:ml-3"
          />
        </div>
        {/* Always shown and only disabled, so it keeps its place in the row. */}
        <Button
          type="button"
          variant="ghost"
          size="icon-sm"
          className="shrink-0 text-muted-foreground"
          disabled={readOnly || (!rating && !rationale)}
          aria-label={t('ui:clearCategory', { category: t(category.label) })}
          title={t('ui:clearRating')}
          onClick={clear}
        >
          <Eraser aria-hidden="true" />
        </Button>
      </div>
      {/* Contained, so a long rationale wraps instead of widening the box, which only fits the ratings. */}
      <Collapsible open={expanded} onOpenChange={setOpen} className="grid grid-cols-1 gap-2 contain-inline-size @2xl:col-start-2">
        <div className="flex items-center gap-2">
          <CollapsibleTrigger asChild>
            {/* The negative margin lines the icon up with the rating segments above. */}
            <Button type="button" variant="ghost" size="sm" className="relative -ml-1.5">
              <MessageSquareText aria-hidden="true" data-icon="inline-start" />
              <span className="sr-only">{t(category.label)}</span> {t('ui:rationale')}
              {rating === 'OMITTED' && <RequiredMark />}
              <ChevronDown aria-hidden="true" data-icon="inline-end" className={cn('transition-transform', expanded && 'rotate-180')} />
            </Button>
          </CollapsibleTrigger>
          {!expanded && rationale && <p className="min-w-0 flex-1 truncate text-sm text-muted-foreground">{rationale}</p>}
        </div>
        <CollapsibleContent className="grid gap-2">
          <Textarea
            aria-label={t('ui:categoryRationale', { category: t(category.label) })}
            value={rationale}
            aria-required={rating === 'OMITTED' || undefined}
            disabled={readOnly}
            onChange={(event) => onChange({ rationale: event.target.value })}
            aria-invalid={Boolean(error)}
            aria-describedby={error ? `${id}-error` : undefined}
          />
          {error && (
            <p id={`${id}-error`} role="alert" className="text-sm text-destructive">
              {t(error, { category: t(category.label) })}
            </p>
          )}
        </CollapsibleContent>
      </Collapsible>
    </div>
  )
}
