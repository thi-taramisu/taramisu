import { showToast } from '@/components/toast/showToast'
import { useTranslation } from 'react-i18next'
import { useId, useState, type FormEvent } from 'react'
import { useParams } from 'react-router-dom'
import { Input } from '@/components/ui/input'
import { Label, RequiredFieldsHint } from '@/components/ui/label'
import { NativeSelect, NativeSelectOption } from '@/components/ui/native-select'
import { Textarea } from '@/components/ui/textarea'
import { ITEM_NAME_MAX_LENGTH, type ItemDefinition, type PatchItemDefinitionBody, type ScopeType } from '../../api/models/item'
import { useItem, useItemAssets, useUpdateItem } from '../../api/queries/items'
import { useProjectAccess } from '../../api/queries/projects'
import { LIFECYCLE_PHASES, SCOPE_TYPES } from './itemOptions'
import { isVersionConflict } from '../../api/versions'
import { entityPath } from '../workspace/entities'
import { WorkspaceFormActions } from '../workspace/WorkspaceFormActions'
import { WorkspaceFormSection } from '../workspace/WorkspaceFormSection'

interface TextFieldDefinition {
  /** A text field of the item that PATCH can change. */
  key: keyof PatchItemDefinitionBody & keyof ItemDefinition
  guidance: string
  label: string
  placeholder: string
  forCompleteness: boolean
}

// These fields matter for completeness, but the definition can be saved as a draft without them.
const TEXT_FIELDS = [
  { key: 'boundary', guidance: 'boundary', label: 'ui:boundary', placeholder: 'ui:boundaryPlaceholder', forCompleteness: true },
  { key: 'functions', guidance: 'functions', label: 'ui:functions', placeholder: 'ui:functionsPlaceholder', forCompleteness: true },
  { key: 'operational_environment', guidance: 'operational-environment', label: 'ui:operationalEnvironment', placeholder: 'ui:environmentPlaceholder', forCompleteness: true },
  { key: 'item_definition_wp_09_01', guidance: 'unstructured-definition', label: 'ui:itemDefinitionText', placeholder: 'ui:itemDefinitionTextPlaceholder', forCompleteness: false },
  { key: 'cybersecurity_specs_wp_10_01', guidance: 'cybersecurity-specifications', label: 'ui:cybersecuritySpecs', placeholder: 'ui:cybersecuritySpecsPlaceholder', forCompleteness: false },
  { key: 'architectural_design', guidance: 'architectural-design', label: 'ui:architecturalDesign', placeholder: 'ui:architecturalDesignPlaceholder', forCompleteness: false },
] as const satisfies readonly TextFieldDefinition[]

type TextField = (typeof TEXT_FIELDS)[number]['key']

type FormValues = Pick<ItemDefinition, 'name' | 'scope_type'> & Record<'lifecycle_phase' | TextField, string>

function toValues(item: ItemDefinition): FormValues {
  return {
    name: item.name,
    scope_type: item.scope_type,
    lifecycle_phase: item.lifecycle_phase ?? '',
    ...(Object.fromEntries(TEXT_FIELDS.map(({ key }) => [key, item[key] ?? ''])) as Record<TextField, string>),
  }
}

/**
 * Definition tab of an item (interactive wireframe): name, scope type, lifecycle phase, boundary, functions, environment, the
 * unstructured item definition, cybersecurity specifications and architectural design.
 */
export function ItemDefinitionTab() {
  const { projectId = '', entityId = '' } = useParams()
  const { data: item } = useItem(projectId, entityId)
  if (!item) return null
  // Remount on item change so the form starts from the saved values.
  return <DefinitionForm key={item.id} item={item} />
}

function DefinitionForm({ item }: { item: ItemDefinition }) {
  const { t } = useTranslation()
  const id = useId()
  const [values, setValues] = useState(() => toValues(item))
  // Last saved state; kept here so a failed refetch of the item cannot make the form dirty again.
  const [saved, setSaved] = useState(values)
  const [version, setVersion] = useState(item.version)
  const [nameError, setNameError] = useState<string>()
  const update = useUpdateItem(item.tara_project_id, item.id)
  const { data: assets } = useItemAssets(item.tara_project_id, item.id)
  const { canEdit, archived } = useProjectAccess(item.tara_project_id)
  // A phase from elsewhere (e.g. an import) stays selectable, so saving other fields does not change it.
  const phases = LIFECYCLE_PHASES.map((phase) => ({ value: phase.value, label: t(phase.label) }))
  if (saved.lifecycle_phase && !phases.some((phase) => phase.value === saved.lifecycle_phase)) {
    phases.push({ value: saved.lifecycle_phase, label: saved.lifecycle_phase })
  }
  const dirty = (Object.keys(values) as (keyof FormValues)[]).some((key) =>
    // The name is saved trimmed, so surrounding spaces alone are no change.
    key === 'name' ? values.name.trim() !== saved.name : values[key] !== saved[key],
  )

  function change(key: keyof FormValues, value: string) {
    setValues((prev) => ({ ...prev, [key]: value }))
    if (!update.isPending) update.reset()
    if (key === 'name') setNameError(undefined)
  }

  function handleSubmit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault()
    if (!canEdit || !dirty || update.isPending) return
    const name = values.name.trim()
    if (!name) {
      setNameError('ui:nameRequired')
      return
    }
    update.mutate(
      {
        version,
        body: {
          name,
          scope_type: values.scope_type,
          lifecycle_phase: values.lifecycle_phase || null,
          ...(Object.fromEntries(TEXT_FIELDS.map(({ key }) => [key, values[key] || null])) as Record<TextField, string | null>),
        },
      },
      {
        onSuccess: (updated) => {
          showToast({ tone: 'success', title: t('feedback.itemSaved', { name: updated.name }) })
          setValues((current) => current === values ? toValues(updated) : current)
          setSaved(toValues(updated))
          setVersion(updated.version)
        },
      },
    )
  }

  return (
    <div className="max-w-[44rem] space-y-6">
      <form id={id} onSubmit={handleSubmit} noValidate className="@container grid gap-4">
        <fieldset disabled={!canEdit} className="contents">
          <RequiredFieldsHint />
          <WorkspaceFormSection title={t('navigation.general')}>
            <div className="grid gap-2">
              <Label htmlFor={`${id}-name`} required>{t('ui:name')}</Label>
              <Input
                id={`${id}-name`} data-guidance="name"
                value={values.name}
                required
                maxLength={ITEM_NAME_MAX_LENGTH}
                onChange={(event) => change('name', event.target.value)}
                aria-invalid={Boolean(nameError)}
                aria-describedby={nameError ? `${id}-name-error` : undefined}
              />
              {nameError && (
                <p id={`${id}-name-error`} role="alert" className="text-sm text-destructive">
                  {t(nameError)}
                </p>
              )}
            </div>
            <div className="grid gap-4 @lg:grid-cols-2">
              <div className="grid gap-2">
                <Label htmlFor={`${id}-scope`} required>{t('ui:scopeType')}</Label>
                <NativeSelect
                  id={`${id}-scope`} data-guidance="scope-type"
                  value={values.scope_type}
                  required
                  onChange={(event) => change('scope_type', event.target.value as ScopeType)}
                  className="w-full"
                >
                  {SCOPE_TYPES.map((scope) => (
                    <NativeSelectOption key={scope.value} value={scope.value}>
                      {t(scope.label)}
                    </NativeSelectOption>
                  ))}
                </NativeSelect>
              </div>
              <div className="grid gap-2">
                <Label htmlFor={`${id}-phase`}>{t('ui:lifecyclePhase')}</Label>
                <NativeSelect
                  id={`${id}-phase`} data-guidance="lifecycle-phase"
                  value={values.lifecycle_phase}
                  onChange={(event) => change('lifecycle_phase', event.target.value)}
                  className="w-full"
                >
                  <NativeSelectOption value="">{t('ui:notSet')}</NativeSelectOption>
                  {phases.map((phase) => (
                    <NativeSelectOption key={phase.value} value={phase.value}>
                      {phase.label}
                    </NativeSelectOption>
                  ))}
                </NativeSelect>
              </div>
            </div>
          </WorkspaceFormSection>
          {[true, false].map((forCompleteness) => (
            <WorkspaceFormSection
              key={String(forCompleteness)}
              title={t(forCompleteness ? 'ui:systemScope' : 'ui:technicalReferences')}
              className="@2xl:grid-cols-2"
            >
              {TEXT_FIELDS.filter((field) => field.forCompleteness === forCompleteness).map((field) => (
                <div key={field.key} className="grid min-w-0 content-start gap-2 @2xl:first:col-span-2">
                  <div className="flex flex-wrap items-baseline gap-x-2 gap-y-1">
                    <Label htmlFor={`${id}-${field.key}`}>{t(field.label)}</Label>
                    {field.forCompleteness && (
                      <span id={`${id}-${field.key}-completeness`} className="text-xs text-muted-foreground">{t('ui:itemCompletenessField')}</span>
                    )}
                  </div>
                  <Textarea
                    id={`${id}-${field.key}`} data-guidance={field.guidance}
                    value={values[field.key]}
                    placeholder={t(field.placeholder)}
                    aria-describedby={field.forCompleteness ? `${id}-${field.key}-completeness` : undefined}
                    onChange={(event) => change(field.key, event.target.value)}
                  />
                </div>
              ))}
            </WorkspaceFormSection>
          ))}
        </fieldset>
        <WorkspaceFormActions
          formId={id}
          access={{ canEdit, archived }}
          dirty={dirty}
          saving={update.isPending}
          next={{ path: `${entityPath(item.tara_project_id, 'items', item.id)}/assets`, label: t('navigation.tabs.assets') }}
          hint={assets?.length === 0 ? t('ui:addFirstAssetHint') : undefined}
          saveError={update.isError ? t(isVersionConflict(update.error) ? 'ui:recordVersionConflict' : 'ui:saveItemError') : undefined}
        />
      </form>
    </div>
  )
}
