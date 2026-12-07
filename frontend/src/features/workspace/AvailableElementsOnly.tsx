import type { ReactNode } from 'react'
import { useTranslation } from 'react-i18next'
import { useParams } from 'react-router-dom'
import type { EntityType } from '../../api/models/tree'
import { canShowElements } from '../../api/projectFeatures'
import { Placeholder } from './Placeholder'

/** Tab content that lists elements of one type; projects without them (see `canShowElements`) show the placeholder of the tab. */
export function AvailableElementsOnly({ tab, type, children }: { tab: string; type: EntityType; children: ReactNode }) {
  const { t } = useTranslation()
  const { projectId = '' } = useParams()
  return canShowElements(projectId, type) ? children : <Placeholder title={t(`navigation.tabs.${tab}`)} />
}
