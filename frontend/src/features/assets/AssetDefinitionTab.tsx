import { showToast } from '@/components/toast/showToast'
import { FormSkeleton } from '@/components/loading/ContentSkeletons'
import { useTranslation } from 'react-i18next'
import { useId, useState, type FormEvent } from 'react'
import { useParams } from 'react-router-dom'
import { Input } from '@/components/ui/input'
import { Label, RequiredFieldsHint } from '@/components/ui/label'
import { NativeSelect, NativeSelectOption } from '@/components/ui/native-select'
import { Textarea } from '@/components/ui/textarea'
import { cn } from '@/lib/utils'
import { ApiError } from '../../api/errors'
import { isVersionConflict } from '../../api/versions'
import type { Asset, AssetRelations, CiaProperty, IdentificationSource } from '../../api/models/asset'
import { useAsset, useAssetRelations, useUpdateAsset } from '../../api/queries/items'
import { useProjectAccess } from '../../api/queries/projects'
import { entityPath } from '../workspace/entities'
import { hasScenarios } from '../../api/projectFeatures'
import { AssetScenarioSummary } from './AssetScenarioSummary'
import { AssetPropertiesField, type PropertyValues } from './AssetPropertiesField'
import { CIA_PROPERTIES } from './ciaProperties'
import { WorkspaceFormActions } from '../workspace/WorkspaceFormActions'
import { WorkspaceFormSection } from '../workspace/WorkspaceFormSection'
import { useRenameFocus } from '../workspace/useRenameFocus'

const IDENTIFICATION_SOURCES: IdentificationSource[] = ['ITEM_DEF', 'IMPACT_RATING', 'THREAT_DERIVED', 'CATALOGUE']

interface FormValues {
  name: string
  description: string
  /** Empty while no source is chosen. */
  identification_source: IdentificationSource | ''
  properties: PropertyValues
}

function toValues(asset: Asset): FormValues {
  const properties = Object.fromEntries(
    CIA_PROPERTIES.map(({ value }) => {
      const declared = asset.properties.find((p) => p.property === value)
      return [value, { declared: Boolean(declared), description: declared?.description ?? '' }]
    }),
  ) as PropertyValues
  return { name: asset.name, description: asset.description ?? '', identification_source: asset.identification_source ?? '', properties }
}

function isSame(a: FormValues, b: FormValues) {
  return (
    // The name is saved trimmed, so surrounding spaces alone are no change.
    a.name.trim() === b.name.trim() &&
    a.description === b.description &&
    a.identification_source === b.identification_source &&
    CIA_PROPERTIES.every(({ value }) => {
      const x = a.properties[value]
      const y = b.properties[value]
      // The description of a property that is not declared is not saved.
      return x.declared === y.declared && (!x.declared || x.description === y.description)
    })
  )
}

/** Definition tab of an asset ("Asset Definition" wireframe): the fields of the data model and the C / I / A properties, saved together. */
export function AssetDefinitionTab() {
  const { t } = useTranslation()
  const { projectId = '', entityId = '' } = useParams()
  const { data: asset } = useAsset(projectId, entityId)
  const relations = useAssetRelations(projectId, entityId)
  if (!asset) return null
  if (!relations.data) {
    return relations.isError ? (
      <p role="alert" className="text-sm text-destructive">{t('ui:assetPage.propertiesLoadError')}</p>
    ) : (
      <FormSkeleton label={t('ui:assetPage.loadingProperties')} />
    )
  }
  // Remount on asset change so the form starts from the saved values.
  return <DefinitionForm key={asset.id} projectId={projectId} asset={asset} relations={relations.data} />
}

function DefinitionForm({ projectId, asset, relations }: { projectId: string; asset: Asset; relations: AssetRelations }) {
  const { t } = useTranslation()
  const id = useId()
  const nameField = useRenameFocus()
  const [values, setValues] = useState(() => toValues(asset))
  // Last saved state; kept here so a failed refetch cannot make the form dirty again.
  const [saved, setSaved] = useState(values)
  // The asset the fields were populated from, with its versions, including during a background refetch.
  const [seen, setSeen] = useState(asset)
  const [nameError, setNameError] = useState<string>()
  const update = useUpdateAsset(projectId, asset.id)
  // Set once a part is saved, so a later failure does not say nothing was saved.
  const [partlySaved, setPartlySaved] = useState(false)
  const { canEdit, archived } = useProjectAccess(projectId)
  const dirty = !isSame(values, saved)
  const hasProperties = seen.properties.length > 0
  // The backend also rejects other conflicts with 409, e.g. a property that someone else declared meanwhile.
  const removesProperty = seen.properties.some(({ property }) => !values.properties[property].declared)
  const hasDamageScenarios = relations.damageScenarios.length > 0
  const inConflict = update.error instanceof ApiError && update.error.status === 409
  const saveError = isVersionConflict(update.error) || (inConflict && !removesProperty)
    ? 'ui:recordVersionConflict'
    : inConflict
      ? 'ui:assetPage.propertyInUseError'
      : partlySaved ? 'ui:assetPage.remainingSaveError' : 'ui:assetPage.saveError'
  const path = entityPath(projectId, 'assets', asset.id)

  function change(next: Partial<FormValues>) {
    setValues((prev) => ({ ...prev, ...next }))
    if (!update.isPending) update.reset()
    if ('name' in next) setNameError(undefined)
  }

  async function save(): Promise<boolean> {
    if (!canEdit || !dirty || update.isPending) return false
    const name = values.name.trim()
    if (!name) {
      setNameError(t('ui:nameRequired'))
      return false
    }
    setPartlySaved(false)
    return update.mutateAsync(
      {
        seen,
        // If a later request fails, trying again starts from what is stored by then.
        onSaved: (stored) => {
          setSaved(toValues(stored))
          setSeen(stored)
          setPartlySaved(true)
        },
        body: {
          name,
          description: values.description || null,
          identification_source: values.identification_source || null,
          properties: CIA_PROPERTIES.filter(({ value }) => values.properties[value].declared).map(({ value }) => ({
            property: value,
            description: values.properties[value].description || null,
          })),
        },
      },
      {
        onSuccess: (updated) => {
          showToast({ tone: 'success', title: t('feedback.assetSaved', { name: updated.name }) })
          setValues((current) => current === values ? toValues(updated) : current)
          setSaved(toValues(updated))
          setSeen(updated)
        },
      },
    ).then(() => true, () => false)
  }

  function handleSubmit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault()
    void save()
  }

  return (
    <form id={id} onSubmit={handleSubmit} noValidate className="@container grid max-w-3xl gap-4">
      <fieldset disabled={!canEdit} className="contents">
        <RequiredFieldsHint />
        <WorkspaceFormSection title={t('navigation.details')} className="@lg:grid-cols-2">
          <div className="grid min-w-0 content-start gap-2">
            <Label htmlFor={`${id}-name`} required>{t('ui:name')}</Label>
            <Input
              id={`${id}-name`}
              value={values.name}
              required
              placeholder={t('ui:assetPage.namePlaceholder')}
              onChange={(event) => change({ name: event.target.value })}
              ref={nameField}
              aria-invalid={Boolean(nameError)}
              aria-describedby={nameError ? `${id}-name-error` : undefined}
            />
            {nameError && (
              <p id={`${id}-name-error`} role="alert" className="text-sm text-destructive">
                {nameError}
              </p>
            )}
          </div>
          <div className="grid min-w-0 content-start gap-2">
            <Label htmlFor={`${id}-source`}>{t('ui:assetPage.identificationSource')}</Label>
            <NativeSelect
              id={`${id}-source`}
              value={values.identification_source}
              onChange={(event) => change({ identification_source: event.target.value as FormValues['identification_source'] })}
              className={cn('w-full', !values.identification_source && 'text-muted-foreground')}
            >
              {/* The source is optional (nullable in the data model), so it can be emptied again. */}
              <NativeSelectOption value="">{t('ui:select')}</NativeSelectOption>
              {IDENTIFICATION_SOURCES.map((source) => (
                <NativeSelectOption key={source} value={source}>
                  {t(`ui:assetPage.identificationSources.${source}`)}
                </NativeSelectOption>
              ))}
            </NativeSelect>
          </div>
          <div className="grid gap-2 @lg:col-span-2">
            <Label htmlFor={`${id}-description`}>{t('ui:description')}</Label>
            <Textarea
              id={`${id}-description`}
              value={values.description}
              placeholder={t('ui:assetPage.descriptionPlaceholder')}
              onChange={(event) => change({ description: event.target.value })}
            />
          </div>
        </WorkspaceFormSection>
        <AssetPropertiesField
          idPrefix={id}
          value={values.properties}
          onChange={(property: CiaProperty, value) => change({ properties: { ...values.properties, [property]: value } })}
          relations={relations}
          relationsPath={`${path}/relations`}
          showUsage={hasScenarios(projectId)}
        />
      </fieldset>
      {hasScenarios(projectId) && <AssetScenarioSummary projectId={projectId} relations={relations} relationsPath={`${path}/relations`} />}
      <WorkspaceFormActions
        formId={id}
        access={{ canEdit, archived }}
        dirty={dirty}
        saving={update.isPending}
        onSave={save}
        next={hasScenarios(projectId) ? {
          path: `${path}/${hasDamageScenarios ? 'risks' : 'relations'}`,
          label: t(hasDamageScenarios ? 'navigation.tabs.risks' : 'navigation.tabs.relations'),
          disabledReason: hasProperties ? undefined : t('ui:assetPropertyNextHint'),
        } : undefined}
        hint={hasProperties && !hasDamageScenarios ? t('ui:assetDamageNextHint') : undefined}
        saveError={update.isError ? [partlySaved && t('ui:assetPage.partlySaved'), t(saveError)].filter(Boolean).join(' ') : undefined}
      />
    </form>
  )
}
