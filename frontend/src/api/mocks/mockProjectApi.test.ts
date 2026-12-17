import { afterEach, describe, expect, it, vi } from 'vitest'
import { ApiError } from '../errors'
import type { Project } from '../models/project'
import { createMockProjectApi } from './mockProjectApi'

const owned: Project = {
  id: 'owned',
  name: 'Owned',
  description: '',
  role: 'OWNER',
  favorite: true,
  archived: false,
  hasImage: false,
  owner: 'Demo User',
  updatedAt: '2026-11-01',
}
const shared: Project = { ...owned, id: 'shared', name: 'Shared', role: 'EDITOR' }

function rejection(promise: Promise<unknown>) {
  return promise.then(
    () => { throw new Error('expected a rejection') },
    (error: unknown) => (error instanceof ApiError ? error.status : error),
  )
}

describe('createMockProjectApi', () => {
  afterEach(() => {
    vi.restoreAllMocks()
  })

  it('archives and restores a project and keeps its favorite status', async () => {
    const api = createMockProjectApi([owned])

    expect(await api.archive('owned')).toMatchObject({ archived: true, favorite: true })
    expect(await api.get('owned')).toMatchObject({ archived: true })
    expect(await api.restore('owned')).toMatchObject({ archived: false, favorite: true })
  })

  it('deletes a project', async () => {
    const api = createMockProjectApi([owned, shared])

    await api.delete('owned')

    expect((await api.list()).map((project) => project.id)).toEqual(['shared'])
    expect(await rejection(api.get('owned'))).toBe(404)
  })

  it('only lets owners archive, restore and delete', async () => {
    const api = createMockProjectApi([shared])

    expect(await rejection(api.archive('shared'))).toBe(403)
    expect(await rejection(api.restore('shared'))).toBe(403)
    expect(await rejection(api.delete('shared'))).toBe(403)
    expect(await api.get('shared')).toMatchObject({ archived: false })
  })

  it('rejects unknown projects with 404', async () => {
    const api = createMockProjectApi([])

    expect(await rejection(api.archive('missing'))).toBe(404)
    expect(await rejection(api.delete('missing'))).toBe(404)
  })

  it('creates an owned project and rejects a blank name', async () => {
    const api = createMockProjectApi([])

    expect(await api.create({ name: '  New  ' })).toMatchObject({ name: 'New', role: 'OWNER', archived: false })
    expect(await rejection(api.create({ name: '   ' }))).toBe(422)
  })

  it('renames a project and rejects a blank name and viewers', async () => {
    const api = createMockProjectApi([owned, { ...shared, role: 'VIEWER' }])

    expect(await api.update('owned', { name: ' Renamed ', description: 'New' })).toMatchObject({
      name: 'Renamed',
      description: 'New',
    })
    expect(await rejection(api.update('owned', { name: '  ', description: '' }))).toBe(422)
    expect(await rejection(api.update('shared', { name: 'Shared', description: '' }))).toBe(403)
    expect(await rejection(api.update('missing', { name: 'Missing', description: '' }))).toBe(404)
  })

  it('stores, replaces and removes the title image of an owned project', async () => {
    const api = createMockProjectApi([owned])

    await api.setImage('owned', new File(['a'], 'a.png', { type: 'image/png' }))
    expect(await api.get('owned')).toMatchObject({ hasImage: true })
    expect(await api.image('owned')).toBe('data:image/png;base64,YQ==')

    await api.setImage('owned', new File(['b'], 'b.jpg', { type: 'image/jpeg' }))
    expect(await api.image('owned')).toBe('data:image/jpeg;base64,Yg==')

    await api.removeImage('owned')
    expect(await api.get('owned')).toMatchObject({ hasImage: false })
    expect((await api.image('owned').catch((error: unknown) => error))).toMatchObject({ status: 404 })
  })

  it('rejects title images of other types and of projects the user does not own', async () => {
    const api = createMockProjectApi([owned, { ...owned, id: 'shared', role: 'EDITOR' }])

    await expect(api.setImage('owned', new File(['a'], 'a.webp', { type: 'image/webp' }))).rejects.toMatchObject({ status: 415 })
    await expect(api.setImage('shared', new File(['a'], 'a.png', { type: 'image/png' }))).rejects.toMatchObject({ status: 403 })
  })

  it('returns copies, so callers cannot change the stored projects', async () => {
    const api = createMockProjectApi([owned])

    const project = await api.get('owned')
    project.archived = true

    expect(await api.get('owned')).toMatchObject({ archived: false })
  })
})
