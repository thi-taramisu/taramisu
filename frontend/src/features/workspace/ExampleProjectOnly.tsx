import type { ReactNode } from 'react'
import { useTranslation } from 'react-i18next'
import { useParams } from 'react-router-dom'
import { hasContentBelowItems } from '../../api/projectFeatures'
import { Placeholder } from './Placeholder'

/** Tab content below an item; projects without it (see `hasContentBelowItems`) show the placeholder of the tab. */
export function ExampleProjectOnly({ tab, children }: { tab: string; children: ReactNode }) {
  const { t } = useTranslation()
  const { projectId = '' } = useParams()
  return hasContentBelowItems(projectId) ? children : <Placeholder title={t(`navigation.tabs.${tab}`)} />
}
