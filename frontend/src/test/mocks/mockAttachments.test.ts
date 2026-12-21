import { describe, expect, it } from 'vitest'
import { createMockAttachments } from './mockAttachments'

const owner = { type: 'assets' as const, id: 'asset-1' }
describe('mock attachments', () => {
  it('isolates projects, preserves file metadata and removes the stored file', async () => {
    const service = createMockAttachments(false)
    const file = new File(['hello'], 'notes.txt', { type: 'text/plain' })
    const uploaded = await service.upload('p-1', owner, file, 'Jonas')
    expect(await service.list('p-2')).toEqual([])
    expect(uploaded).toMatchObject({ name: 'notes.txt', type: 'text/plain', size: 5, owner, uploadedBy: 'Jonas' })
    expect((await service.download('p-1', uploaded.id)).size).toBe(5)
    await expect(service.download('p-2', uploaded.id)).rejects.toMatchObject({ status: 404 })
    await expect(service.delete('p-2', uploaded.id)).rejects.toMatchObject({ status: 404 })
    const [listed] = await service.list('p-1')
    listed.owner.id = 'changed'
    expect((await service.list('p-1'))[0].owner).toEqual(owner)
    await service.delete('p-1', uploaded.id)
    await expect(service.download('p-1', uploaded.id)).rejects.toMatchObject({ status: 404 })
    expect(await service.list('p-1')).toEqual([])
  })
})
