import { useQuery } from '@tanstack/react-query'
import { useTranslation } from 'react-i18next'
import { useLocation, useMatch } from 'react-router-dom'
import { useApi } from '../../api/ApiProvider'
import { ApiError, isNotFound } from '../../api/errors'
import type { components } from '../../api/schema'
import { useAuth } from '../../auth/useAuth'
import { Button } from '@/components/ui/button'
import { NotFoundPage } from '../../pages/NotFoundPage'
import { ProjectHeader } from './ProjectHeader'

function findElement(items: components['schemas']['ProjectExportItem'][], type: string, id: string) {
  for (const item of items) {
    const elements = {
      assets: item.assets,
      'attack-paths': item.attack_paths,
      'damage-scenarios': item.damage_scenarios,
      'threat-scenarios': item.threat_scenarios,
    }
    if (!Object.hasOwn(elements, type)) return
    const element = elements[type as keyof typeof elements]?.find((row) => row.id === id)
    if (element) return {
      name: 'name' in element ? element.name : element.title,
      code: element.display_id,
      description: 'description' in element ? element.description
        : 'technical_notes' in element ? element.technical_notes
        : 'road_user_harm_description' in element ? element.road_user_harm_description
        : 'analysis_approach' in element ? element.analysis_approach : undefined,
    }
  }
}

/** Read-only destinations while the editable workspace services use local data. */
export function BackendRecordPage({ projectId }: { projectId: string }) {
  const { client } = useApi()
  const { user } = useAuth()
  const { t } = useTranslation()
  const itemId = useLocation().state?.searchItemId
  const projectRoute = useMatch('/projects/:projectId')
  const entity = useMatch('/projects/:projectId/:type/:entityId')?.params
  const record = useQuery({
    queryKey: ['workspace-record', user?.sub, projectId, entity?.type, entity?.entityId, itemId],
    enabled: Boolean(projectRoute || entity),
    gcTime: 0,
    refetchOnWindowFocus: false,
    queryFn: async ({ signal }) => {
      const params = { path: { id: projectId } }
      const type = entity?.type
      const id = entity?.entityId
      if (type && id && type !== 'items' && (type === 'threat-scenarios' || typeof itemId !== 'string')) {
        const { data, response } = await client.GET('/api/v1/projects/{id}/export', { params, signal })
        if (!data) throw new ApiError(response.status, response.statusText)
        const element = findElement(data.items ?? [], type, id)
        if (!element) throw new ApiError(404, 'Element not found')
        return { ...element, projectName: data.project.name }
      }
      const { data, response } = await client.GET('/api/v1/projects/{id}', { params, signal })
      if (!data) throw new ApiError(response.status, response.statusText)
      const projectName = data.name
      if (type && id) {
        // The flat route identifies a project. Verify the item's membership before an item-scoped child read.
        const item = await client.GET('/api/v1/projects/{project_id}/item-definitions/{item_id}', {
          params: { path: { project_id: projectId, item_id: type === 'items' ? id : itemId } }, signal,
        })
        if (!item.data) throw new ApiError(item.response.status, item.response.statusText)
        if (type === 'items') return { projectName, name: item.data.name, code: item.data.display_id, description: item.data.boundary }
        const options = { params: { path: { item_definition_id: item.data.id, id } }, signal }
        if (type === 'assets') {
          const asset = await client.GET('/api/v1/item-definitions/{item_definition_id}/assets/{id}', options)
          if (!asset.data) throw new ApiError(asset.response.status, asset.response.statusText)
          return { projectName, name: asset.data.name, code: asset.data.display_id, description: asset.data.description }
        }
        if (type === 'damage-scenarios') {
          const damage = await client.GET('/api/v1/item-definitions/{item_definition_id}/damage-scenarios/{id}', options)
          if (!damage.data) throw new ApiError(damage.response.status, damage.response.statusText)
          return { projectName, name: damage.data.title, code: damage.data.display_id, description: damage.data.road_user_harm_description }
        }
        if (type === 'attack-paths') {
          const attack = await client.GET('/api/v1/item-definitions/{item_definition_id}/attack-paths/{id}', options)
          if (!attack.data) throw new ApiError(attack.response.status, attack.response.statusText)
          return { projectName, name: attack.data.title, code: attack.data.display_id, description: undefined }
        }
        throw new ApiError(404, 'Unknown element type')
      }
      return { name: data.name, projectName: data.name, description: data.description, code: undefined }
    },
  })
  if ((!projectRoute && !entity) || isNotFound(record.error)) return <NotFoundPage />
  if (record.isError) return <main className="space-y-2 p-6">
    <p role="alert">{t('ui:loadElementsError')}</p>
    <Button onClick={() => void record.refetch()}>{t('ui:retry')}</Button>
  </main>
  if (!record.data) return <output>{t('ui:loading')}</output>
  return <>
    <ProjectHeader projectId={projectId} projectName={record.data.projectName} />
    <main className="space-y-3 p-6">
      <h1 className="text-xl font-semibold">{record.data.name}</h1>
      {record.data.code && <p>{record.data.code}</p>}
      {record.data.description && <p>{record.data.description}</p>}
    </main>
  </>
}
