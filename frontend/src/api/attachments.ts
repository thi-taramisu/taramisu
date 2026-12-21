import { ApiError } from './errors'
import type { Attachment, AttachmentOwner, AttachmentService } from './models/attachment'

interface Metadata {
  id: string
  project_id: string
  file_name: string
  content_type: string
  size_bytes: number
  created_at: string
}

function path(projectId: string, owner?: AttachmentOwner, id?: string) {
  const segment = owner?.type === 'items' ? 'item-definitions' : owner?.type
  const scope = owner && owner.type !== 'projects' ? `/${segment}/${encodeURIComponent(owner.id)}` : ''
  return `${import.meta.env.VITE_API_BASE_URL ?? ''}/api/v1/projects/${encodeURIComponent(projectId)}${scope}/attachments${id ? `/${encodeURIComponent(id)}` : ''}`
}

function view(row: Metadata, owner: AttachmentOwner): Attachment {
  return { id: row.id, projectId: row.project_id, owner, name: row.file_name, type: row.content_type, size: row.size_bytes, uploadedAt: row.created_at }
}

export function createAttachments(
  getToken: () => Promise<string | null>,
  recoverSession: (rejectedToken: string) => Promise<boolean>,
): AttachmentService {
  async function withSession<T>(send: (token: string) => Promise<T>): Promise<T> {
    const token = await getToken()
    if (!token) throw new ApiError(401, 'Authentication required')
    try {
      return await send(token)
    } catch (error) {
      // Only a rejected authentication may be retried. Network failures can occur after a write was accepted.
      if (!(error instanceof ApiError) || error.status !== 401 || !await recoverSession(token)) throw error
      const renewedToken = await getToken()
      if (!renewedToken) throw error
      return send(renewedToken)
    }
  }

  function request(url: string, method = 'GET') {
    return withSession(async (token) => {
      const response = await fetch(url, { method, headers: { Authorization: `Bearer ${token}` } })
      if (!response.ok) throw new ApiError(response.status, response.statusText)
      return response
    })
  }
  return {
    async list(projectId, owner = { type: 'projects', id: projectId }) {
      const files: Attachment[] = []
      for (let offset = 0; ; offset += 100) {
        const response = await request(`${path(projectId, owner)}?limit=100&offset=${offset}`)
        const rows: Metadata[] = await response.json() ?? []
        files.push(...rows.map((row) => view(row, owner)))
        if (rows.length < 100) return files
      }
    },
    async upload(projectId, owner, file, _uploadedBy, onProgress) {
      const body = new FormData()
      body.append('file', file)
      return withSession((token) => new Promise<Attachment>((resolve, reject) => {
        const xhr = new XMLHttpRequest()
        xhr.open('POST', path(projectId, owner))
        xhr.setRequestHeader('Authorization', `Bearer ${token}`)
        xhr.responseType = 'json'
        xhr.timeout = 120_000
        xhr.upload.addEventListener('progress', (event) => {
          if (event.lengthComputable) onProgress?.(Math.round(event.loaded / event.total * 100))
        })
        xhr.addEventListener('load', () => {
          if (xhr.status === 201 && xhr.response?.id) resolve(view(xhr.response, owner))
          else reject(new ApiError(xhr.status, xhr.statusText))
        }, { once: true })
        for (const event of ['error', 'timeout', 'abort']) {
          xhr.addEventListener(event, () => reject(new Error('Upload interrupted')), { once: true })
        }
        xhr.send(body)
      }))
    },
    async download(projectId, id, owner) {
      return (await request(path(projectId, owner, id))).blob()
    },
    async delete(projectId, id, owner) {
      await request(path(projectId, owner, id), 'DELETE')
    },
  }
}
