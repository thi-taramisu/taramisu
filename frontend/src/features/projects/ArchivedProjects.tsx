import { ArchiveRestore } from 'lucide-react'
import { useTranslation } from 'react-i18next'
import type { Project } from '@/api/models/project'
import { Button } from '@/components/ui/button'
import { Card, CardDescription, CardHeader, CardTitle } from '@/components/ui/card'
import { ProjectImage } from './ProjectImage'

export function ArchivedProjects({ projects, pending, onRestore }: {
  projects: Project[]
  pending: boolean
  onRestore: (project: Project) => void
}) {
  const { t } = useTranslation()
  if (projects.length === 0) return <p className="text-sm text-muted-foreground">{t('ui:noArchivedProjects')}</p>
  return (
    <div className="space-y-3">
      {projects.map((project) => (
        <Card key={project.id} className="py-3">
          <CardHeader className="flex flex-row items-center gap-4">
            <ProjectImage projectId={project.id} image={project.image} className="size-14 rounded-md" />
            <div className="min-w-0 flex-1">
              <CardTitle>{project.name}</CardTitle>
              <CardDescription>{project.description} &middot; {project.owner}</CardDescription>
            </div>
            <Button type="button" variant="outline" disabled={pending} onClick={() => onRestore(project)}
              aria-label={t('ui:restoreNamedProject', { name: project.name })}>
              <ArchiveRestore aria-hidden="true" className="size-4" />{t('ui:restoreProject')}
            </Button>
          </CardHeader>
        </Card>
      ))}
    </div>
  )
}
