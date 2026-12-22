import { afterEach, expect, it, vi } from 'vitest'
import { createAttachments } from './attachments'

afterEach(() => vi.unstubAllGlobals())

it('recovers the rejected session and retries the request with its replacement token', async () => {
  const request = vi.fn<typeof fetch>()
    .mockResolvedValueOnce(new Response(null, { status: 401 }))
    .mockResolvedValueOnce(Response.json([]))
  vi.stubGlobal('fetch', request)
  const getToken = vi.fn<() => Promise<string | null>>().mockResolvedValueOnce('old').mockResolvedValueOnce('renewed')
  const recover = vi.fn<(token: string) => Promise<boolean>>().mockResolvedValue(true)

  expect(await createAttachments(getToken, recover).list('project')).toEqual([])
  expect(recover).toHaveBeenCalledExactlyOnceWith('old')
  expect(request.mock.calls.map(([, options]) => options?.headers)).toEqual([
    { Authorization: 'Bearer old' },
    { Authorization: 'Bearer renewed' },
  ])
})

it('renews after an upload gets a 401 and never retries a forbidden upload', async () => {
  const tokens: string[] = []
  const send = vi.fn<(file: FormDataEntryValue | null) => void>()
  class UploadRequest extends EventTarget {
    upload = new EventTarget()
    status = 0
    open() {}
    setRequestHeader(_name: string, value: string) { tokens.push(value) }
    send(body: FormData) {
      send(body.get('file'))
      this.status = tokens.length === 1 ? 401 : 403
      this.dispatchEvent(new Event('load'))
    }
  }
  vi.stubGlobal('XMLHttpRequest', UploadRequest)
  const getToken = vi.fn<() => Promise<string | null>>().mockResolvedValueOnce('old').mockResolvedValueOnce('renewed')
  const recover = vi.fn<(token: string) => Promise<boolean>>().mockResolvedValue(true)
  const attachments = createAttachments(getToken, recover)
  const file = new File(['evidence'], 'evidence.txt', { type: 'text/plain' })

  await expect(attachments.upload('project', { type: 'projects', id: 'project' }, file, 'Uploader')).rejects.toMatchObject({ status: 403 })
  expect(recover).toHaveBeenCalledExactlyOnceWith('old')
  expect(tokens).toEqual(['Bearer old', 'Bearer renewed'])
  expect(send.mock.calls).toEqual([[file], [file]])
})
