import { useTranslation } from 'react-i18next'
import { Link } from 'react-router-dom'
import type { AssetRelations } from '../../api/models/asset'
import { EntityLink } from '../workspace/EntityLink'
import { WorkspaceFormSection } from '../workspace/WorkspaceFormSection'
import { assetScenarioLinks } from './assetScenarioLinks'

const previewLimit = 3

export function AssetScenarioSummary({ projectId, relationsPath, relations }: {
  projectId: string
  relationsPath: string
  relations: AssetRelations
}) {
  const { t } = useTranslation()
  const { damageScenarios, targeting, viaDamage } = assetScenarioLinks(relations)
  const groups = [
    { type: 'damage-scenarios', title: t('ui:relationDamageTitle'), entities: damageScenarios, tab: 'impact' },
    { type: 'threat-scenarios', title: t('ui:assetPage.relationTargetingTitle'), entities: targeting, tab: '' },
    { type: 'threat-scenarios', title: t('ui:assetPage.relationViaDamageTitle'), entities: viaDamage, tab: '' },
  ] as const
  const withLinks = groups.filter(({ entities }) => entities.length > 0)
  return (
    <WorkspaceFormSection title={t('ui:assetPage.scenarioSummary')}>
      {withLinks.length === 0 ? (
        <p className="text-sm text-muted-foreground">{t('ui:assetPage.scenarioSummaryEmpty')}</p>
      ) : (
        <div className="grid gap-3 @xl:grid-cols-3">
          {withLinks.map(({ title, type, entities, tab }) => (
            <div key={title} className="min-w-0 space-y-1">
              <h3 className="text-xs font-medium text-muted-foreground">
                {title}{entities.length > previewLimit && ` (${entities.length})`}
              </h3>
              <ul aria-label={title} className="space-y-1 wrap-anywhere text-sm">
                {entities.slice(0, previewLimit).map((entity) => (
                  <li key={entity.id}><EntityLink projectId={projectId} type={type} entity={entity} tab={tab} /></li>
                ))}
              </ul>
            </div>
          ))}
        </div>
      )}
      <Link to={relationsPath} className="w-fit rounded-sm text-sm font-medium text-primary underline underline-offset-2 focus-visible:outline-2 focus-visible:outline-ring">
        {t('ui:assetPage.viewAllScenarioLinks')}
      </Link>
    </WorkspaceFormSection>
  )
}
