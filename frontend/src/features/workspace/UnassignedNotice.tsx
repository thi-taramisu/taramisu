import { Inbox, Link2 } from 'lucide-react'
import { useTranslation } from 'react-i18next'
import { Link, useSearchParams } from 'react-router-dom'
import { useItemThreatScenarios } from '../../api/queries/items'
import { useProjectAccess } from '../../api/queries/projects'
import { Button } from '@/components/ui/button'

export function UnassignedNotice({ projectId, itemId }: { projectId: string; itemId: string }) {
  const { canEdit } = useProjectAccess(projectId)
  const threats = useItemThreatScenarios(projectId, itemId)
  const { t } = useTranslation()
  const [params] = useSearchParams()
  const search = new URLSearchParams(params)
  search.delete('view')
  const hint = !canEdit ? t('ui:readOnlyThreatLink')
    : threats.isLoadingError ? t('ui:loadItemThreatsError')
    : threats.data?.length === 0 ? t('ui:noParentThreat') : undefined

  return (
    <div className="flex flex-wrap items-center gap-x-3 gap-y-2 rounded-lg border bg-muted/50 px-3 py-2 text-sm">
      <span className="inline-flex items-center gap-2 font-medium">
        <Inbox aria-hidden="true" className="size-4 text-muted-foreground" />
        {t('navigation.unassigned')}
      </span>
      {hint && <span className="text-muted-foreground">{hint}</span>}
      <Button asChild size="sm" variant="outline" className="ml-auto">
        <Link to={{ pathname: 'relations', search: search.toString(), hash: '#parent' }}>
          <Link2 aria-hidden="true" />
          {hint || threats.isPending ? t('ui:viewRelations') : t('ui:linkParentThreat')}
        </Link>
      </Button>
    </div>
  )
}
