import { Link } from 'react-router-dom'
import { useRef } from 'react'
import { useTranslation } from 'react-i18next'
import { Archive, ArchiveRestore, ArrowRight, Ellipsis, Star, Trash2, Plus, CalendarDays, UserRound } from 'lucide-react'
import { Card, CardTitle, CardDescription } from '@/components/ui/card'
import { Button } from '@/components/ui/button'
import { isExampleProject } from '@/api/mocks/data/headlamp'
import type { Project } from '@/api/models/project'
import { formatProjectDate } from './formatProjectDate'
import { ProjectMetrics } from './ProjectMetrics'
import { ProjectImage } from './ProjectImage'
import { DropdownMenu, DropdownMenuContent, DropdownMenuItem, DropdownMenuTrigger } from '@/components/ui/dropdown-menu'

export type ProjectAction = 'firstItem' | 'archive' | 'delete'

type FavoriteProps = {
  project: Project
  pending: boolean
  onClick: () => void
  compact?: boolean
}

export function FavoriteButton({ project, pending, onClick, compact }: FavoriteProps) {
  const { t } = useTranslation()
  const { name, favorite } = project
  return (
    <Button
      type="button"
      variant="ghost"
      size="icon"
      className={compact
        ? 'size-8 opacity-0 group-hover:opacity-100 focus-visible:opacity-100 pointer-coarse:opacity-100'
        : 'relative z-10 size-8 shrink-0 text-muted-foreground aria-pressed:text-primary'}
      aria-disabled={pending}
      onClick={onClick}
      aria-label={t(favorite ? 'ui:removeFavorite' : 'ui:addFavorite', { name })}
      aria-pressed={favorite}
    >
      <Star className={compact ? 'size-3' : 'size-4'} fill={favorite && !compact ? 'currentColor' : 'none'} />
    </Button>
  )
}

type ProjectCardProps = {
  project: Project
  now: Date
  favoritePending: boolean
  grid: boolean
  justCreated: boolean
  onFavorite: () => void
  onAction: (action: ProjectAction, opener: HTMLButtonElement | null) => void
}

export function ProjectCard({ project, grid, justCreated, now, favoritePending, onFavorite, onAction }: ProjectCardProps) {
  const { t, i18n } = useTranslation()
  const opener = useRef<HTMLButtonElement>(null)
  const projectName = isExampleProject(project.id) ? t('ui:exampleProjectName', { name: project.name }) : project.name
  const identity = (
    <>
      <ProjectImage projectId={project.id} image={project.image} className="size-9 rounded-lg" />
      <Link
        to={`/projects/${project.id}`}
        className="min-w-0 flex-1 after:absolute after:inset-0 after:z-1 focus-visible:after:ring-2 focus-visible:after:ring-inset focus-visible:after:ring-ring"
        aria-label={justCreated ? `${t('workspace.openProject')} – ${projectName}` : projectName}
      >
        <CardTitle className={grid ? 'line-clamp-2 text-base font-semibold tracking-tight wrap-anywhere' : 'truncate text-sm font-semibold'} title={project.name}>
          {project.name}
        </CardTitle>
        {justCreated && (
          <span className="inline-flex items-center gap-1 text-[13px] font-medium text-primary group-hover/card:underline">
            {t('workspace.openProject')} <ArrowRight aria-hidden className="size-3.5" />
          </span>
        )}
        {!grid && !justCreated && <CardDescription className="truncate text-[13px]" title={project.description}>{project.description}</CardDescription>}
      </Link>
    </>
  )
  const favorite = <FavoriteButton project={project} pending={favoritePending} onClick={onFavorite} />
  const actions = (
    <DropdownMenu>
      <DropdownMenuTrigger asChild>
        <Button
          type="button"
          variant="ghost"
          size="icon"
          className="relative z-10 size-8 shrink-0 text-muted-foreground"
          ref={opener}
          aria-label={t('ui:projectActions', { name: project.name })}
        >
          <Ellipsis className="size-4" />
        </Button>
      </DropdownMenuTrigger>

      <DropdownMenuContent align="end" className="w-max">
        <DropdownMenuItem onSelect={() => onAction('archive', opener.current)}>
          <Archive className="size-4" />
          {t('ui:archiveProject')}
        </DropdownMenuItem>

        <DropdownMenuItem variant="destructive" onSelect={() => onAction('delete', opener.current)}>
          <Trash2 className="size-4" />
          {t('ui:deleteProject')}
        </DropdownMenuItem>
      </DropdownMenuContent>
    </DropdownMenu>
  )
  const metadata = (
    <div className={grid
      ? 'flex items-center justify-between gap-2 border-t bg-muted/25 px-4 py-2.5'
      : 'order-last flex w-full items-center justify-between pl-1 @2xl:contents'}>
      <span className="inline-flex items-center gap-1.5 text-xs font-medium text-muted-foreground">
        <UserRound aria-hidden className={grid ? 'size-3.5' : 'size-3.5 @2xl:hidden'} />
        {t(`ui:${project.role.toLowerCase()}`)}
      </span>
      <time
        className="inline-flex items-center justify-end gap-1.5 text-xs text-muted-foreground capitalize tabular-nums"
        title={project.updatedAt}
        dateTime={project.updatedAt}
      >
        {grid && <CalendarDays aria-hidden className="size-3.5" />}
        {formatProjectDate(project.updatedAt, now, i18n.language)}
      </time>
    </div>
  )
  const metrics = project.summary?.items === 0 ? (
    <div className={grid
      ? 'my-auto flex flex-wrap items-center justify-between gap-2 rounded-lg bg-muted/50 p-3 text-[13px]'
      : 'order-last flex w-full flex-wrap items-baseline gap-x-3 text-xs @2xl:order-none @2xl:col-span-2'}>
      <span className="text-muted-foreground">{t('workspace.noItem')}</span>
      {(project.role === 'OWNER' || project.role === 'EDITOR') && (
        <Button
          variant="link"
          size="sm"
          className="relative z-10 h-auto px-0 text-[13px]"
          onClick={event => onAction('firstItem', event.currentTarget)}
        >
          <Plus />{t('workspace.firstItem')}
        </Button>
      )}
    </div>
  ) : <ProjectMetrics summary={project.summary} card={grid} />

  if (grid) {
    return (
      <Card className="relative isolate row-span-4 mb-4 grid min-w-0 grid-rows-subgrid gap-0 rounded-xl border p-0 shadow-xs ring-0 transition-colors hover:border-primary/50">
        <div className="flex items-center gap-2.5 px-4 pt-4">
          {identity}
          <div className="-mr-1.5 flex shrink-0">{favorite}{actions}</div>
        </div>
        <CardDescription className="mx-4 mt-2 line-clamp-2 text-[13px] leading-5 wrap-anywhere" title={project.description}>
          {project.description}
        </CardDescription>
        <div className="flex min-h-25 flex-col p-4">{metrics}</div>
        {metadata}
      </Card>
    )
  }

  return (
    <Card className="relative isolate min-h-15 justify-center gap-0 rounded-none bg-transparent py-2.5 shadow-none ring-0 hover:bg-muted/50">
      <div className="flex flex-wrap items-center gap-3 px-3 @2xl:grid @2xl:project-table-columns">
        {favorite}
        <div className="flex min-w-0 flex-1 items-center gap-3">
          {identity}
        </div>
        {metrics}
        {metadata}
        {actions}
      </div>
    </Card>
  )
}

export function ArchivedProjectRow({ project, onRestore }: { project: Project; onRestore: () => void }) {
  const { t } = useTranslation()
  return (
    <Card className="flex-row flex-wrap items-center gap-3 border px-4 py-2.5 shadow-xs ring-0">
      <ProjectImage projectId={project.id} image={project.image} className="size-9 rounded-lg" />
      <div className="min-w-0 flex-[1_1_10rem] wrap-anywhere">
        <CardTitle className="text-sm font-semibold">{project.name}</CardTitle>
        <CardDescription className="text-[13px]">
          {[project.description, project.owner].filter(Boolean).join(' · ')}
        </CardDescription>
      </div>
      <Button type="button" variant="outline" onClick={onRestore}
        aria-label={t('ui:restoreNamedProject', { name: project.name })}>
        <ArchiveRestore className="size-4" />
        {t('ui:restoreProject')}
      </Button>
    </Card>
  )
}
