import { showToast } from '@/components/toast/showToast'
import { useTranslation } from 'react-i18next'
import { useId, useState, type FormEvent } from 'react'
import { useParams } from 'react-router-dom'
import { Checkbox } from '@/components/ui/checkbox'
import { Input } from '@/components/ui/input'
import { Label, RequiredFieldsHint } from '@/components/ui/label'
import { NativeSelect, NativeSelectOption } from '@/components/ui/native-select'
import { cn } from '@/lib/utils'
import type { AnalysisApproach, AttackPath, AttackStep } from '../../api/models/attackPath'
import { useAttackPath, useUpdateAttackPath } from '../../api/queries/items'
import { useProjectAccess } from '../../api/queries/projects'
import { isVersionConflict } from './writeErrors'
import { AttackStepsField, type StepDraft } from './AttackStepsField'
import { entityPath } from '../workspace/entities'
import { HelpPopover } from '../workspace/HelpPopover'
import { WorkspaceFormActions } from '../workspace/WorkspaceFormActions'
import { WorkspaceFormSection } from '../workspace/WorkspaceFormSection'
import { useRenameFocus } from '../workspace/useRenameFocus'

const APPROACHES: { value: AnalysisApproach; label: string }[] = [
  { value: 'TOP_DOWN', label: 'ui:topDown' },
  { value: 'BOTTOM_UP', label: 'ui:bottomUp' },
]

interface FormValues {
  title: string
  /** Empty while no approach is chosen. */
  analysis_approach: AnalysisApproach | ''
  is_partial_early_stage: boolean
}

function toValues(path: AttackPath): FormValues {
  return { title: path.title, analysis_approach: path.analysis_approach ?? '', is_partial_early_stage: path.is_partial_early_stage }
}

function toDrafts(steps: AttackStep[] | null): StepDraft[] {
  return (steps ?? []).map((step, index) => ({ key: index + 1, description: step.description }))
}

/** Steps without text are not saved. */
function toSteps(drafts: StepDraft[]): AttackStep[] {
  return drafts.map((draft) => ({ description: draft.description.trim() })).filter((step) => step.description)
}

/** Definition tab of an attack path ("AP Definition" wireframe): the fields of the data model and the ordered steps. */
export function AttackPathDefinitionTab() {
  const { projectId = '', entityId = '' } = useParams()
  const { data: path } = useAttackPath(projectId, entityId)
  if (!path) return null
  // Remount on attack path change so the form starts from the saved values.
  return <DefinitionForm key={path.id} projectId={projectId} path={path} />
}

function DefinitionForm({ projectId, path }: { projectId: string; path: AttackPath }) {
  const { t } = useTranslation()
  const id = useId()
  const nameField = useRenameFocus()
  const [values, setValues] = useState(() => toValues(path))
  const [steps, setSteps] = useState(() => toDrafts(path.attack_steps_and_weaknesses))
  // Last saved state; kept here so a failed refetch cannot make the form dirty again.
  const [saved, setSaved] = useState(path)
  const [titleError, setTitleError] = useState<string>()
  const update = useUpdateAttackPath(projectId, path.id, saved.version)
  const { canEdit, archived } = useProjectAccess(projectId)
  const dirty =
    values.title.trim() !== saved.title ||
    (values.analysis_approach || null) !== saved.analysis_approach ||
    values.is_partial_early_stage !== saved.is_partial_early_stage ||
    (!saved.unsupported_steps && JSON.stringify(toSteps(steps)) !== JSON.stringify(saved.attack_steps_and_weaknesses ?? []))

  function change(next: Partial<FormValues>) {
    setValues((prev) => ({ ...prev, ...next }))
    // Keeps Save disabled while a request runs; resetting would also drop its success callback.
    if (!update.isPending) update.reset()
    if ('title' in next) setTitleError(undefined)
  }

  function handleSubmit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault()
    if (!canEdit || !dirty || update.isPending) return
    const title = values.title.trim()
    if (!title) {
      setTitleError('ui:nameRequired')
      return
    }
    update.mutate(
      {
        title,
        analysis_approach: values.analysis_approach || null,
        is_partial_early_stage: values.is_partial_early_stage,
        // Steps in an unsupported format are left as they are.
        ...(!saved.unsupported_steps && { attack_steps_and_weaknesses: toSteps(steps) }),
      },
      {
        // Takes over the saved values only where nothing was edited while saving.
        onSuccess: (updated) => {
          showToast({ tone: 'success', title: t('feedback.attackSaved', { name: updated.title }) })
          setValues((current) => (current === values ? toValues(updated) : current))
          setSteps((current) => (current === steps ? toDrafts(updated.attack_steps_and_weaknesses) : current))
          setSaved(updated)
        },
      },
    )
  }

  const partialCheckbox = (
    <div className="flex items-center gap-1">
      <Label className="font-normal">
        <Checkbox checked={values.is_partial_early_stage} onCheckedChange={(checked) => change({ is_partial_early_stage: checked === true })} />{t('ui:partialAttackPath')}</Label>
      {/* Outside the label, so opening the help does not change the checkbox. */}
      <HelpPopover label={t('ui:partialAttackPathHelp.label')} title={t('ui:partialAttackPath')} align="end">
        <div className="grid gap-1.5 text-xs text-muted-foreground">
          <p>{t('ui:partialAttackPathHelp.when')}</p>
          <p>{t('ui:partialAttackPathHelp.effect')}</p>
        </div>
      </HelpPopover>
    </div>
  )

  return (
    <form id={id} onSubmit={handleSubmit} noValidate className="@container grid max-w-4xl gap-4">
      <fieldset disabled={!canEdit} className="contents">
        <RequiredFieldsHint />
        <WorkspaceFormSection title={t('navigation.details')} className="@lg:grid-cols-2">
          <div className="grid min-w-0 content-start gap-2">
            <Label htmlFor={`${id}-title`} required>{t('ui:name')}</Label>
            <Input
              id={`${id}-title`}
              value={values.title}
              required
              onChange={(event) => change({ title: event.target.value })}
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
          <div className="grid min-w-0 content-start gap-2">
            <Label htmlFor={`${id}-approach`}>{t('ui:analysisApproach')}</Label>
            <NativeSelect
              id={`${id}-approach`}
              value={values.analysis_approach}
              onChange={(event) => change({ analysis_approach: event.target.value as FormValues['analysis_approach'] })}
              className={cn('w-full', !values.analysis_approach && 'text-muted-foreground')}
            >
              <NativeSelectOption value="">{t('ui:select')}</NativeSelectOption>
              {APPROACHES.map((approach) => (
                <NativeSelectOption key={approach.value} value={approach.value}>
                  {t(approach.label)}
                </NativeSelectOption>
              ))}
            </NativeSelect>
          </div>
        </WorkspaceFormSection>
        {saved.unsupported_steps ? (
          <div className="grid gap-2">
            {partialCheckbox}
            <p role="note" className="text-sm text-muted-foreground">{t('ui:attackPathApi.unsupportedSteps')}</p>
          </div>
        ) : (
          <AttackStepsField
            actions={partialCheckbox}
            steps={steps}
            onChange={(next) => {
              setSteps(next)
              if (!update.isPending) update.reset()
            }}
          />
        )}
      </fieldset>
      <WorkspaceFormActions
        formId={id}
        access={{ canEdit, archived }}
        dirty={dirty}
        saving={update.isPending}
        next={{ path: `${entityPath(projectId, 'attack-paths', path.id)}/rating`, label: t('navigation.tabs.rating') }}
        saveError={update.isError ? t(isVersionConflict(update.error) ? 'ui:attackPathApi.conflict' : 'ui:theAttackPathCouldNotBeSavedPleaseTryAgain') : undefined}
      />
    </form>
  )
}
