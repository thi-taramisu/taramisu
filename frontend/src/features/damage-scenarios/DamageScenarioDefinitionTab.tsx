import { showToast } from '@/components/toast/showToast'
import { isVersionConflict } from '../../api/versions'
import { useTranslation } from 'react-i18next'
import { useId, useState, type FormEvent } from 'react'
import { useParams } from 'react-router-dom'
import { Input } from '@/components/ui/input'
import { Label, RequiredFieldsHint } from '@/components/ui/label'
import { Textarea } from '@/components/ui/textarea'
import type { DamageScenario } from '../../api/models/damageScenario'
import { useDamageScenario, useImpactRatings, useUpdateDamageScenario } from '../../api/queries/items'
import { useProjectAccess } from '../../api/queries/projects'
import { entityPath } from '../workspace/entities'
import { WorkspaceFormActions } from '../workspace/WorkspaceFormActions'
import { WorkspaceFormSection } from '../workspace/WorkspaceFormSection'
import { useRenameFocus } from '../workspace/useRenameFocus'

const TEXT_FIELDS = [
  {
    key: 'functionality_adverse_relation',
    label: 'ui:functionalityRelation',
    placeholder: 'ui:functionalityPlaceholder',
  },
  { key: 'road_user_harm_description', label: 'ui:roadUserHarm', placeholder: 'ui:roadUserHarmPlaceholder' },
] as const

type FormValues = Pick<DamageScenario, 'title'> & Record<(typeof TEXT_FIELDS)[number]['key'], string>

function toValues(scenario: DamageScenario): FormValues {
  return {
    title: scenario.title,
    functionality_adverse_relation: scenario.functionality_adverse_relation ?? '',
    road_user_harm_description: scenario.road_user_harm_description ?? '',
  }
}

/** Definition tab of a damage scenario ("DS Definition" wireframe): name and the fields of the data model. */
export function DamageScenarioDefinitionTab() {
  const { projectId = '', entityId = '' } = useParams()
  const { data: scenario } = useDamageScenario(projectId, entityId)
  if (!scenario) return null
  // Remount on damage scenario change so the form starts from the saved values.
  return <DefinitionForm key={scenario.id} projectId={projectId} scenario={scenario} />
}

function DefinitionForm({ projectId, scenario }: { projectId: string; scenario: DamageScenario }) {
  const { t } = useTranslation()
  const id = useId()
  const nameField = useRenameFocus()
  const [values, setValues] = useState(() => toValues(scenario))
  // Last saved state; kept here so a failed refetch cannot make the form dirty again.
  const [saved, setSaved] = useState(values)
  const [titleError, setTitleError] = useState<string>()
  const update = useUpdateDamageScenario(projectId, scenario.id)
  const { canEdit, archived } = useProjectAccess(projectId)
  const ratings = useImpactRatings(projectId, scenario.id)
  const rated = ratings.data?.some(({ rating_value }) => rating_value && rating_value !== 'OMITTED') ?? false
  const dirty = (Object.keys(values) as (keyof FormValues)[]).some((key) =>
    // The title is saved trimmed, so surrounding spaces alone are no change.
    key === 'title' ? values.title.trim() !== saved.title.trim() : values[key] !== saved[key],
  )

  function change(key: keyof FormValues, value: string) {
    setValues((prev) => ({ ...prev, [key]: value }))
    // Keeps Save disabled while a request runs; resetting would also drop its success callback.
    if (!update.isPending) update.reset()
    if (key === 'title') setTitleError(undefined)
  }

  async function save(): Promise<boolean> {
    if (!canEdit || !dirty || update.isPending) return false
    const title = values.title.trim()
    if (!title) {
      setTitleError('ui:nameRequired')
      return false
    }
    return update.mutateAsync(
      {
        title,
        expectedVersion: scenario.version,
        functionality_adverse_relation: values.functionality_adverse_relation || null,
        road_user_harm_description: values.road_user_harm_description || null,
      },
      {
        // Takes over the saved values only where nothing was edited while saving.
        onSuccess: (updated) => {
          showToast({ tone: 'success', title: t('feedback.damageSaved', { name: updated.title }) })
          setValues((current) => (current === values ? toValues(updated) : current))
          setSaved(toValues(updated))
        },
      },
    ).then(() => true, () => false)
  }

  function handleSubmit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault()
    void save()
  }

  return (
    <form id={id} onSubmit={handleSubmit} noValidate className="grid max-w-2xl gap-4">
      <fieldset disabled={!canEdit} className="contents">
        <RequiredFieldsHint />
        <WorkspaceFormSection title={t('navigation.details')}>
          <div className="grid gap-2">
            <Label htmlFor={`${id}-title`} required>{t('ui:name')}</Label>
            <Input
              id={`${id}-title`}
              value={values.title}
              required
              onChange={(event) => change('title', event.target.value)}
              ref={nameField}
              aria-invalid={Boolean(titleError)}
              aria-describedby={titleError ? `${id}-title-error` : undefined}
            />
            {titleError && (
              <p id={`${id}-title-error`} role="alert" className="text-sm text-destructive">
                {t(titleError)}
              </p>
            )}
          </div>
          {TEXT_FIELDS.map((field) => (
            <div key={field.key} className="grid gap-2">
              <Label htmlFor={`${id}-${field.key}`}>{t(field.label)}</Label>
              <Textarea
                id={`${id}-${field.key}`}
                value={values[field.key]}
                placeholder={t(field.placeholder)}
                onChange={(event) => change(field.key, event.target.value)}
              />
            </div>
          ))}
        </WorkspaceFormSection>
      </fieldset>
      <WorkspaceFormActions
        formId={id}
        access={{ canEdit, archived }}
        dirty={dirty}
        saving={update.isPending}
        onSave={save}
        next={{
          path: `${entityPath(projectId, 'damage-scenarios', scenario.id)}/${rated ? 'relations' : 'impact'}`,
          label: t(rated ? 'navigation.tabs.relations' : 'navigation.tabs.impact'),
          disabledReason: ratings.isPending ? t('ui:loadingImpact') : undefined,
        }}
        hint={rated ? t('ui:damageThreatNextHint') : undefined}
        saveError={update.isError ? t(isVersionConflict(update.error) ? 'ui:concurrentChange' : 'ui:saveDamageError') : undefined}
      />
    </form>
  )
}
