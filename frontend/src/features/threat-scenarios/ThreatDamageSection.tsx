import { useRelationFeedback } from '../relations/useRelationFeedback'
import { useTranslation } from 'react-i18next'
import type { ThreatScenario, ThreatScenarioRelations } from '../../api/models/threatScenario'
import { useItemDamageScenarios, useSetThreatDamageLink } from '../../api/queries/items'
import { useProject } from '../../api/queries/projects'
import { CreateDamageScenarioDialog } from '../damage-scenarios/CreateDamageScenarioDialog'
import { RelationSection } from '../relations/RelationSection'
import { formatEntityId } from '../workspace/entities'

interface ThreatDamageSectionProps {
  projectId: string
  scenario: ThreatScenario
  linked: ThreatScenarioRelations['damageScenarios']
}

/** Damage scenarios of a threat scenario on its Relations tab; new ones can be created and linked in one go. */
export function ThreatDamageSection({ projectId, scenario, linked }: ThreatDamageSectionProps) {
  const { t } = useTranslation()
  const feedback = useRelationFeedback()
  // Links stay within the item that owns the threat scenario.
  const itemScenarios = useItemDamageScenarios(projectId, scenario.item_definition_id)
  const link = useSetThreatDamageLink(projectId, scenario.id)
  const projectName = useProject(projectId).data?.name ?? ''

  return (
    <RelationSection
      projectId={projectId}
      type="damage-scenarios"
      direction="up"
      title={t('ui:relationDamageTitle')}
      pluralLabel={t('ui:relationDamagePlural')}
      removeEffect={t('ui:removeLinkWithTargets')}
      elementLabel={t('entitiesInline.damage-scenarios')}
      rows={linked}
      candidates={itemScenarios.data?.filter((ds) => !linked.some((l) => l.id === ds.id)) ?? []}
      candidatesLoading={itemScenarios.isPending}
      candidatesError={itemScenarios.isLoadingError ? t('ui:loadItemDamageError') : undefined}
      pending={link.isPending}
      onAdd={(id) => link.mutate({ id, linked: true }, feedback('linked', itemScenarios.data?.find((entry) => entry.id === id)))}
      onRemove={(id) => link.mutate({ id, linked: false }, feedback('unlinked', linked.find((entry) => entry.id === id)))}
      renderCreateDialog={(dialog) => (
        <CreateDamageScenarioDialog
          {...dialog}
          projectId={projectId}
          projectName={projectName}
          lockedItemId={scenario.item_definition_id}
          onCreated={(created) => link.mutateAsync({ id: created.id, linked: true })}
          onCreatedError={(created) => t('ui:createdLinkError', { code: formatEntityId(created.code) })}
        />
      )}
    />
  )
}
