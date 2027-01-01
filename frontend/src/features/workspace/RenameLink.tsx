import { Pencil } from 'lucide-react'
import { useTranslation } from 'react-i18next'
import { Link, useSearchParams } from 'react-router-dom'
import { Button } from '@/components/ui/button'
import type { EntityType } from '../../api/models/tree'
import { useProjectAccess } from '../../api/queries/projects'
import { entityPath } from './entities'
import { RENAME } from './useRenameFocus'

/** Leads from the heading of an element to its name field on the Definition tab, for users who can edit. */
export function RenameLink({ projectId, type, entityId }: { projectId: string; type: EntityType; entityId: string }) {
  const { t } = useTranslation()
  const { canEdit } = useProjectAccess(projectId)
  const [searchParams] = useSearchParams()
  if (!canEdit) return null
  const search = new URLSearchParams(searchParams)
  search.delete('view')
  return (
    <Button asChild variant="ghost" size="icon-sm" className="-ml-7 align-top text-muted-foreground">
      <Link to={{ pathname: entityPath(projectId, type, entityId), search: search.toString() }} state={RENAME}
        aria-label={t('ui:rename')} title={t('ui:rename')}>
        <Pencil aria-hidden="true" />
      </Link>
    </Button>
  )
}
