import { useTranslation } from 'react-i18next'
import { showToast } from '@/components/toast/showToast'
import { useEffect, useRef } from 'react'
import { useQueryClient } from '@tanstack/react-query'
import { useNavigate } from 'react-router-dom'
import { useApi } from '@/api/ApiProvider'
import { ApiError } from '@/api/errors'
import { useSessionMutation } from '@/api/queries/session'

class InvalidProjectField extends Error {}
class UnsupportedProjectVersion extends Error {}

export function importError(error: Error | null) {
  if (error instanceof InvalidProjectField) return 'ui:invalidProjectField'
  if (error instanceof UnsupportedProjectVersion) return 'ui:unsupportedProjectVersion'
  if (error instanceof SyntaxError) return 'ui:invalidProjectFile'
  if (error instanceof ApiError) {
    if (error.status === 413) return 'ui:projectFileTooLarge'
    if (error.status === 403 || error.status === 404) return 'ui:projectImportAccess'
    if (error.status === 400 || error.status === 422) return 'ui:invalidProjectFile'
  }
  return 'ui:importProjectFailed'
}

export function useImportProject() {
  const { t } = useTranslation()
  const mounted = useRef(false)
  useEffect(() => {
    mounted.current = true
    return () => { mounted.current = false }
  }, [])
  const { client } = useApi()
  const cache = useQueryClient()
  const navigate = useNavigate()
  const upload = useSessionMutation({
    networkMode: 'always',
    mutationFn: async (file: File) => {
      if (file.size > 10 * 1024 * 1024) throw new ApiError(413, 'File too large')
      const json = await file.text()
      const body = JSON.parse(json)
      if (!body || typeof body !== 'object' || Array.isArray(body)) throw new SyntaxError('Expected project document')
      const { data, error, response } = await client.POST('/api/v1/projects/import', {
        body, bodySerializer: () => json,
      })
      if (!data || !response.ok) {
        // A newer document can fail schema validation before the server checks its version.
        const unsupported = response.status === 422 && (
          (Number.isInteger(body.format_version) && body.format_version !== 1)
          || error?.errors?.some(issue => issue.location === 'body.format_version' && issue.message === 'unsupported version')
        )
        if (unsupported) throw new UnsupportedProjectVersion()
        const field = error?.errors?.[0]?.location?.replace(/^body\./, '')
        if (field && response.status === 422) throw new InvalidProjectField(field)
        throw new ApiError(response.status, error?.detail ?? error?.title ?? response.statusText)
      }
      return data.id
    },
    onSuccess: (id, file) => {
      void cache.invalidateQueries({ queryKey: ['project-list'] })
      void cache.invalidateQueries({ queryKey: ['search'] })
      if (!mounted.current) return
      showToast({ tone: 'success', title: t('feedback.projectImported', { name: file.name }) })
      void navigate(`/projects/${id}`)
    },
  })
  return upload
}
