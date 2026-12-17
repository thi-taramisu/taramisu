import { memo } from 'react'
import { cn } from '@/lib/utils'
import { generatedProjectImage } from './projectImageSource'

/** Decorative image: the adjacent project title supplies the accessible name. */
export const ProjectImage = memo(function ProjectImage({ projectId, className }: { projectId: string; className?: string }) {
  return (
    <div className={cn('flex shrink-0 items-center justify-center overflow-hidden bg-card', className)}>
      <img src={generatedProjectImage(projectId)} alt="" className="size-full object-cover" />
    </div>
  )
})
