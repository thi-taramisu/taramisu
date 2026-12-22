import { memo } from 'react'
import { cn } from '@/lib/utils'
import type { Project } from '@/api/models/project'
import { useProjectImage } from '@/api/queries/projects'
import { generatedProjectImage, isProjectImageSource } from './projectImageSource'

/** Decorative image: the adjacent project title supplies the accessible name. */
export const ProjectImage = memo(function ProjectImage({ project, className }: {
  project: Pick<Project, 'id' | 'version' | 'hasImage'>
  className?: string
}) {
  // While the title image loads, or if it fails, the generated image stands in for it.
  const { data } = useProjectImage(project)
  const source = project.hasImage && isProjectImageSource(data) ? data : generatedProjectImage(project.id)

  return (
    <div className={cn('flex shrink-0 items-center justify-center overflow-hidden bg-card', className)}>
      <img src={source} alt="" className="size-full object-cover" />
    </div>
  )
})
