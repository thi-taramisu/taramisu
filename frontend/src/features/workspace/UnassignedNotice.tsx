import { Inbox, Link2 } from 'lucide-react'
import { useTranslation } from 'react-i18next'
import { Link, useSearchParams } from 'react-router-dom'
import { useItemAssets, useItemScenarios } from '../../api/queries/items'
import { useProjectAccess } from '../../api/queries/projects'
import { Button } from '@/components/ui/button'
import { entityPath } from './entities'

interface NoticeProps {
  projectId: string
  itemId: string
  parent: 'assets' | 'damage-scenarios' | 'threat-scenarios'
}

export function UnassignedNotice({ projectId, itemId, parent }: NoticeProps) {
  const { t } = useTranslation()
  const { canEdit } = useProjectAccess(projectId)
  if (!canEdit) {
    const hint = parent === 'assets' ? t('ui:readOnlyAssetLink')
      : parent === 'damage-scenarios' ? t('ui:readOnlyDamageLink') : t('ui:readOnlyThreatLink')
    return <Notice hint={hint} />
  }

  return parent === 'assets'
    ? <AssetNotice projectId={projectId} itemId={itemId} />
    : <ScenarioNotice projectId={projectId} itemId={itemId} parent={parent} />
}

function AssetNotice({ projectId, itemId }: Omit<NoticeProps, 'parent'>) {
  const { t } = useTranslation()
  const assets = useItemAssets(projectId, itemId)
  if (assets.isLoadingError) return <Notice hint={t('ui:loadItemAssetsError')} />
  if (assets.data && !assets.data.some((asset) => asset.properties.length > 0)) {
    return <Notice hint={t('ui:noParentAsset')} action={t('ui:viewItemAssets')} href={entityPath(projectId, 'items', itemId) + '/assets'} />
  }
  return <Notice action={assets.isPending ? undefined : t('ui:linkParentAsset')} />
}

function ScenarioNotice({ projectId, itemId, parent }: NoticeProps & { parent: 'damage-scenarios' | 'threat-scenarios' }) {
  const { t } = useTranslation()
  const scenarios = useItemScenarios(projectId, itemId, parent)
  const damage = parent === 'damage-scenarios'
  if (scenarios.isLoadingError) return <Notice hint={damage ? t('ui:loadItemDamageError') : t('ui:loadItemThreatsError')} />
  if (!scenarios.data?.length) {
    return <Notice hint={scenarios.isPending ? undefined : damage ? t('ui:noParentDamage') : t('ui:noParentThreat')} />
  }
  return <Notice action={damage ? t('ui:linkParentDamage') : t('ui:linkParentThreat')} />
}

function Notice({ action, hint, href }: { action?: string; hint?: string; href?: string }) {
  const { t } = useTranslation()
  const [params] = useSearchParams()
  const search = new URLSearchParams(params)
  search.delete('view')

  return (
    <div className="flex flex-wrap items-center gap-x-3 gap-y-2 rounded-lg border bg-muted/50 px-3 py-2 text-sm">
      <span className="inline-flex items-center gap-2 font-medium">
        <Inbox aria-hidden="true" className="size-4 text-muted-foreground" />
        {t('navigation.unassigned')}
      </span>
      {hint && <span className="text-muted-foreground">{hint}</span>}
      <Button asChild size="sm" variant="outline" className="ml-auto">
        <Link to={href ?? { pathname: 'relations', search: search.toString(), hash: '#parent' }}>
          <Link2 aria-hidden="true" />
          {action ?? t('ui:viewRelations')}
        </Link>
      </Button>
    </div>
  )
}
