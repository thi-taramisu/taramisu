import { useTranslation } from 'react-i18next'
import { useState, type FormEvent } from 'react'
import { useParams } from 'react-router-dom'
import { Button } from '@/components/ui/button'
import { Input } from '@/components/ui/input'
import { Label } from '@/components/ui/label'
import { Textarea } from '@/components/ui/textarea'
import { generatedProjectImage } from '../projects/projectImageSource'
import { ApiError, isNotFound, isUnauthorized } from '../../api/errors'
import { isVersionConflict } from '../../api/versions'
import { SignInPrompt } from '../../auth/SignInPrompt'
import type { Project } from '../../api/models/project'
import { resetFailed, useProject, useProjectAccess, useUpdateProject } from '../../api/queries/projects'
import { ProjectImageInput } from './ProjectImageInput'
import { ExportProjectFile } from '../projects/ExportProjectFile'
import { isExampleProject } from '@/api/mocks/data/headlamp'
import { ProjectLifecycleSettings } from './ProjectLifecycleSettings'

/** Translation key of the message for a failed save. */
function saveError(error: unknown) {
  if (isVersionConflict(error)) return 'ui:recordVersionConflict'
  if (error instanceof ApiError && error.status === 403) return 'ui:onlyOwnersCanChangeTheProject'
  return 'ui:theProjectCouldNotBeSavedPleaseTryAgain'
}

/** Name, description and image; Save sends name and description, the image is not uploaded yet (#231). */
function DetailsForm({ project }: { project: Project }) {
  const { t } = useTranslation()
  // The backend lets only owners change the project settings (`update-tara-project`).
  const canEdit = useProjectAccess(project.id).canEdit && project.role === 'OWNER'
  const updateProject = useUpdateProject()
  // Keep the version that the uncontrolled fields were populated from, including during a background refetch.
  const [version, setVersion] = useState(project.version)

  function handleSubmit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault()
    if (updateProject.isPending) return
    const form = new FormData(event.currentTarget)
    updateProject.mutate({
      projectId: project.id,
      version,
      name: String(form.get('name') ?? ''),
      description: String(form.get('description') ?? ''),
    }, { onSuccess: (saved) => setVersion(saved.version) })
  }

  return (
    // A change after saving hides "Saved" and an old error, so neither describes values that were not sent.
    <form
      onSubmit={handleSubmit}
      onChange={() => {
        if (updateProject.isSuccess) updateProject.reset()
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
        <ProjectImageInput defaultValue={project.image ?? null} generatedImage={generatedProjectImage(project.id)} />
      </fieldset>
      {updateProject.isError && (
        <p role="alert" className="text-sm text-destructive">
          {t(saveError(updateProject.error))}
        </p>
      )}
      {canEdit && (
        <div className="flex items-center justify-end gap-3">
          <output className="text-sm text-muted-foreground">
            {updateProject.isSuccess ? t('ui:saved') : ''}
          </output>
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
      {project.isPending && <p className="text-sm text-muted-foreground">{t('ui:loadingProject')}</p>}
      {isUnauthorized(project.error) && <SignInPrompt>{t('ui:signInToSeeThisProject')}</SignInPrompt>}
      {/* A 404 is handled by the settings page. */}
      {project.isError && !isNotFound(project.error) && !isUnauthorized(project.error) && (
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
