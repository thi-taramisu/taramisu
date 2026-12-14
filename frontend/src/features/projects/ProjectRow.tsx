import { Link } from 'react-router-dom'
import { useRef } from 'react'
import { useTranslation } from 'react-i18next'
import { Archive, Ellipsis, Star, Trash2 } from 'lucide-react'
import { Card, CardTitle, CardDescription } from '@/components/ui/card'
import { Button } from '@/components/ui/button'
import type { Project } from '@/api/models/project'
import { formatProjectDate } from './formatProjectDate'
import { ProjectRiskBar } from './ProjectRiskBar'
import { ProjectMetrics } from './ProjectMetrics'
import { ProjectImage } from './ProjectImage'
import { DropdownMenu, DropdownMenuContent, DropdownMenuItem, DropdownMenuTrigger } from '@/components/ui/dropdown-menu'

type Props = {
  project: Project
  now: Date
  favoritePending: boolean
  grid: boolean
  onFirstItem: (opener: HTMLButtonElement) => void
  onFavorite: () => void
  onArchive: (opener: HTMLButtonElement | null) => void
  onDelete: (opener: HTMLButtonElement | null) => void
}
export function ProjectRow({ project, grid, now, favoritePending, onFirstItem, onFavorite, onArchive, onDelete }: Props) {
  const { t, i18n } = useTranslation()
  const opener = useRef<HTMLButtonElement>(null)
  const identity = (
    <>
      <ProjectImage projectId={project.id} image={project.image}
        className={grid ? 'size-12 rounded-lg' : 'size-[30px] shrink-0 rounded-md'} />
      <Link to={`/projects/${project.id}`} className="min-w-0 flex-1 cursor-pointer text-left after:absolute after:inset-0 after:z-1 focus-visible:after:ring-2 focus-visible:after:ring-inset focus-visible:after:ring-ring"
        aria-label={t('workspace.openNamed', { name: project.name })}>
        <CardTitle className={grid ? 'truncate text-base font-semibold' : 'truncate text-sm font-semibold'} title={project.name}>{project.name}</CardTitle>
        <CardDescription className={grid ? 'truncate text-sm' : 'truncate text-xs'} title={project.description}>{project.description}</CardDescription>
      </Link>
    </>
  )
  const favorite = (
    <Button
      type="button"
      variant="ghost"
      size="icon"
      className={grid ? 'relative z-10 size-7 shrink-0' : 'relative z-10 shrink-0'}
      onClick={onFavorite}
      aria-label={
        project.favorite
          ? t('ui:removeFavorite', { name: project.name })
          : t('ui:addFavorite', { name: project.name })
      }
      aria-disabled={favoritePending}
      aria-pressed={project.favorite}
    >
      <Star className={grid ? 'size-4' : 'size-5'} fill={project.favorite ? 'currentColor' : 'none'} />
    </Button>
  )
  const actions = (
    <DropdownMenu>
      <DropdownMenuTrigger asChild>
        <Button
          type="button"
          variant="ghost"
          size="icon"
          className={grid
            ? 'absolute top-5 left-5 z-10 size-6 bg-card opacity-0 group-hover/card:opacity-100 focus-visible:opacity-100 data-[state=open]:opacity-100 pointer-coarse:opacity-100'
            : 'relative z-10 shrink-0'}
          ref={opener}
          aria-label={t('ui:projectActions', { name: project.name })}
        >
          <Ellipsis className={grid ? 'size-4' : 'size-5'} />
        </Button>
      </DropdownMenuTrigger>

      <DropdownMenuContent align="end" className="w-max">
        <DropdownMenuItem onSelect={() => onArchive(opener.current)}>
          <Archive className="size-4" />
          {t('ui:archiveProject')}
        </DropdownMenuItem>

        <DropdownMenuItem variant="destructive" onSelect={() => onDelete(opener.current)}>
          <Trash2 className="size-4" />
          {t('ui:deleteProject')}
        </DropdownMenuItem>
      </DropdownMenuContent>
    </DropdownMenu>
  )
  const role = <span className="rounded border bg-muted px-1.5 text-xs font-medium tracking-wide">{t(`ui:${project.role.toLowerCase()}`)}</span>
  const date = <time className="capitalize" title={project.updatedAt} dateTime={project.updatedAt}>{formatProjectDate(project.updatedAt, now, i18n.language)}</time>

  if (grid) {
    return (
      <Card className="relative isolate min-w-0 gap-4 rounded-xl border p-5 shadow-none ring-0 hover:border-muted-foreground/50">
        <div className="flex items-center gap-2">
          {identity}
          {favorite}
        </div>
        <ProjectRiskBar counts={project.summary?.risk_counts} unrated={project.summary?.unrated ?? 0} />
        <div className="flex min-w-0 items-center gap-2">
          {role}
          <span className="min-w-0 flex-1 truncate text-xs text-muted-foreground">
            {project.summary?.max_risk === null ? t('workspace.notAssessed') : date}
          </span>
        </div>
        {actions}
      </Card>
    )
  }

  return (
    <Card className="relative isolate min-h-[54px] justify-center gap-0 rounded-none bg-transparent py-1 shadow-none ring-0 hover:bg-muted/50">
      <div className="flex flex-wrap items-center gap-2 px-2 lg:grid lg:project-table-columns">
        {favorite}
        <div className="flex min-w-0 flex-1 items-center gap-2">
          {identity}
        </div>
        {project.summary?.items === 0 ? (
          <div className="order-last flex w-full flex-wrap items-baseline gap-x-2 pl-1 text-xs text-muted-foreground lg:order-none lg:col-span-2">
            <span>{t('workspace.noItem')}</span>
            {(project.role === 'OWNER' || project.role === 'EDITOR') &&
              <Button variant="link" size="sm" className="relative z-10 h-auto px-0 text-xs"
                onClick={event => onFirstItem(event.currentTarget)}>{t('workspace.firstItem')}</Button>}
          </div>
        ) : <ProjectMetrics summary={project.summary} />}
        <div className="hidden justify-self-start uppercase sm:block">{role}</div>
        <div className="hidden text-right text-xs tabular-nums text-muted-foreground lg:block">{date}</div>
        {actions}
      </div>
    </Card>
  )
}
