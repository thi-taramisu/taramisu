import { GraphSkeleton } from '@/components/loading/GraphSkeleton'
import { useTranslation } from 'react-i18next'
import { lazy, Suspense } from 'react'

const ItemDefinitionFlow = lazy(() => import('./ItemDefinitionFlow').then((module) => ({ default: module.ItemDefinitionFlow })))

export function ItemDefinitionDiagram() {
  const { t } = useTranslation()
  return <Suspense fallback={<GraphSkeleton label={t('ui:loadingDiagram')} />}><ItemDefinitionFlow /></Suspense>
}
