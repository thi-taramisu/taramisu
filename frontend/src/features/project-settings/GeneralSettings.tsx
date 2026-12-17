import { showToast } from '@/components/toast/showToast'
import { FormSkeleton } from '@/components/loading/ContentSkeletons'
import { useTranslation } from 'react-i18next'
import { useState, type FormEvent } from 'react'
import { useParams } from 'react-router-dom'
import { Button } from '@/components/ui/button'
import { Input } from '@/components/ui/input'
import { Label } from '@/components/ui/label'
import { Textarea } from '@/components/ui/textarea'
import { generatedProjectImage } from '../projects/projectImageSource'
import { ApiError, isNotFound } from '../../api/errors'
import { isVersionConflict } from '../../api/versions'
import type { Project } from '../../api/models/project'
import { ProjectImageError, resetFailed, useProject, useProjectAccess, useProjectImage, useUpdateProject } from '../../api/queries/projects'
import { ProjectImageInput } from './ProjectImageInput'
import { ExportProjectFile } from '../projects/ExportProjectFile'
import { isExampleProject } from '@/api/mocks/data/headlamp'
import { ProjectLifecycleSettings } from './ProjectLifecycleSettings'

/** Translation key of the message for a failed save. */
function saveError(error: unknown) {
  if (error instanceof ProjectImageError) return 'ui:theProjectImageCouldNotBeSaved'
  if (isVersionConflict(error)) return 'ui:recordVersionConflict'
  if (error instanceof ApiError && error.status === 403) return 'ui:onlyOwnersCanChangeTheProject'
  return 'ui:theProjectCouldNotBeSavedPleaseTryAgain'
}

/** The image the form submits: a new file, `null` to remove the saved one, `undefined` to keep it. */
function imageChange(form: HTMLFormElement, hasImage: boolean) {
  const file = (form.elements.namedItem('image') as HTMLInputElement | null)?.files?.[0]
  if (file) return file
  return hasImage && new FormData(form).get('removeImage') === 'true' ? null : undefined
}

/** Name, description and image; Save sends all three. */
function DetailsForm({ project }: { project: Project }) {
  const { t } = useTranslation()
  // The backend lets only owners change the project settings (`update-tara-project`).
  const canEdit = useProjectAccess(project.id).canEdit && project.role === 'OWNER'
  const updateProject = useUpdateProject()
  // Keep the version that the uncontrolled fields were populated from, including during a background refetch.
  const [version, setVersion] = useState(project.version)
  const image = useProjectImage(project)
  // Remounts the image input after a save, so it shows the saved image and does not submit the file again.
  const [imageInput, setImageInput] = useState(0)

  function handleSubmit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault()
    if (updateProject.isPending) return
    const form = new FormData(event.currentTarget)
    updateProject.mutate({
      projectId: project.id,
      version,
      name: String(form.get('name') ?? ''),
      description: String(form.get('description') ?? ''),
      image: imageChange(event.currentTarget, project.hasImage),
    }, {
      onSuccess: (saved) => {
        setVersion(saved.version)
        setImageInput((key) => key + 1)
        showToast({ tone: 'success', title: t('feedback.projectSaved', { name: saved.name }) })
      },
      onError: (error) => {
        // The name and description were saved and raised the version; the image can be saved again.
        if (error instanceof ProjectImageError) setVersion(error.project.version)
      },
    })
  }

  return (
    <form
      onSubmit={handleSubmit}
      onChange={() => {
        resetFailed(updateProject)
      }}
      className="grid gap-4"
    >
      <h1 className="text-lg font-semibold">{t('navigation.general')}</h1>
      {/* Archived projects and members other than owners see the details disabled and no Save. */}
      <fieldset disabled={!canEdit} className="contents">
        <div className="grid gap-2">
          <Label htmlFor="project-name">{t('ui:name')}</Label>
          {/* The pattern also rejects names that only contain spaces. */}
          <Input id="project-name" name="name" defaultValue={project.name} required pattern=".*\S.*" />
        </div>
        <div className="grid gap-2">
          <Label htmlFor="project-description">{t('ui:description')}</Label>
          <Textarea id="project-description" name="description" defaultValue={project.description} className="min-h-32" />
        </div>
        <ProjectImageInput key={imageInput} defaultValue={image.data ?? null} generatedImage={generatedProjectImage(project.id)} />
      </fieldset>
      {updateProject.isError && (
        <p role="alert" className="text-sm text-destructive">
          {t(saveError(updateProject.error))}
        </p>
      )}
      {canEdit && (
        <div className="flex items-center justify-end gap-3">
          <Button type="submit" disabled={updateProject.isPending}>
            {updateProject.isPending ? t('ui:saving') : t('ui:save')}
          </Button>
        </div>
      )}
    </form>
  )
}

export function GeneralSettings() {
  const { t } = useTranslation()
  const { projectId = '' } = useParams()
  const project = useProject(projectId)

  return (
    <div className="grid gap-8">
      {project.isPending && <FormSkeleton label={t('ui:loadingProject')} />}
      {/* A 404 is handled by the settings page. */}
      {project.isError && !isNotFound(project.error) && (
        <div className="flex items-center justify-between gap-2">
          <p role="alert" className="text-sm text-destructive">
            {t('ui:theProjectCouldNotBeLoaded')}
          </p>
          <Button variant="outline" size="sm" onClick={() => void project.refetch()}>
            {t('ui:retry')}
          </Button>
        </div>
      )}
      {/* Keyed by the project, so the fields show its values when another project's settings open, and by its
          archived state: archiving and unarchiving raise the version, and the read-only form has no draft to keep. */}
      {project.data && <DetailsForm key={`${project.data.id}:${project.data.archived}`} project={project.data} />}
      {/* Outside the form, so its buttons do not submit it. */}
      {project.data && !isExampleProject(projectId) && <ExportProjectFile key={`backup-${projectId}`} project={project.data} />}
      <ProjectLifecycleSettings projectId={projectId} />
    </div>
  )
}
