import { act, fireEvent, screen, waitFor, within } from '@testing-library/react'
import { describe, expect, it, vi } from 'vitest'
import { createMockAttachments } from '../../test/mocks/mockAttachments'
import { createMockItemApi } from '../../test/mocks/mockItemApi'
import { setupDockedWorkspace } from '../../test/dockedWorkspace'
import { renderApp } from '../../test/renderApp'
import { validateAttachment } from '../../api/attachmentValidation'
import { openTree } from '../../test/openTree'

setupDockedWorkspace()
const page = '/projects/headlamp/assets/a-01'
const textFile = (name = 'notes.txt') => new File(['notes'], name, { type: 'text/plain' })
const api = () => ({ ...createMockItemApi(), attachments: createMockAttachments(false) })
function drop(target: Element, files: File[]) {
  const dataTransfer = { types: ['Files'], files, dropEffect: 'none' }
  fireEvent.dragEnter(target, { dataTransfer })
  fireEvent.dragOver(target, { dataTransfer })
  fireEvent.drop(target, { dataTransfer })
}
const uploads = () => within(screen.getByRole('region', { name: 'File uploads' }))

describe('attachment file drops', () => {
  it.each(['tree', 'page', 'attachments'])('attaches files to the %s target and consumes the drop once', async (surface) => {
    const services = api()
    renderApp(page, services)
    if (surface === 'tree') await openTree()
    const asset = await screen.findByRole('link', { name: 'AS-2 Body control ECU firmware, Asset' })
    const target = surface === 'tree' ? asset.closest('[data-filetree-row]')!
      : surface === 'page' ? screen.getByRole('main').querySelector('[data-file-drop-zone]')!
      : screen.getByRole('region', { name: 'Attachments' }).closest('[data-file-drop-zone]')!
    const dataTransfer = { types: ['Files'], files: [textFile()], dropEffect: 'none' }
    fireEvent.dragOver(target, { dataTransfer })
    expect(target).toHaveAttribute('data-file-drop', 'active')
    fireEvent.drop(target, { dataTransfer })
    expect(await uploads().findByText('Uploaded')).toBeVisible()
    const files = await services.attachments.list('headlamp')
    expect(files).toHaveLength(1)
    expect(files[0].owner).toEqual({ type: 'assets', id: surface === 'tree' ? 'a-02' : 'a-01' })
  })
  it('shows independent progress and failures for a batch without losing successful files', async () => {
    const services = api()
    const upload = services.attachments.upload
    let release!: () => void
    const pending = new Promise<void>((resolve) => { release = resolve })
    services.attachments.upload = vi.fn<typeof upload>().mockImplementation(async (projectId, owner, file, user, progress) => {
      if (file.name === 'failed.txt') throw new Error('Offline')
      progress?.(40)
      await pending
      return upload(projectId, owner, file, user, progress)
    })
    renderApp(page, services)
    await screen.findByRole('link', { name: 'AS-1 Headlamp on/off command, Asset' })
    drop(screen.getByRole('main').querySelector('[data-file-drop-zone]')!, [textFile('good.txt'), textFile('failed.txt'), new File(['x'], 'bad.exe', { type: 'application/octet-stream' })])
    expect(await uploads().findByRole('progressbar', { name: 'Uploading good.txt' })).toHaveAttribute('value', '40')
    expect(within(uploads().getByText('failed.txt').closest('li')!).getByRole('alert')).toHaveTextContent('could not be uploaded')
    expect(within(uploads().getByText('bad.exe').closest('li')!).getByRole('alert')).toHaveTextContent('Use PDF')
    await act(async () => release())
    await waitFor(() => expect(uploads().getByText('Uploaded')).toBeVisible())
    expect((await services.attachments.list('headlamp')).map((file) => file.name)).toEqual(['good.txt'])
    expect(services.attachments.upload).toHaveBeenCalledTimes(2)
  })
  it.each(['archived', 'viewer'])('ignores internal tree drags and rejects drops for %s projects', async (access) => {
    const services = api()
    const project = await services.projects.get('headlamp')
    services.projects.get = async () => ({ ...project, archived: access === 'archived', role: access === 'viewer' ? 'VIEWER' : project.role })
    renderApp(page, services)
    const row = (await screen.findByRole('link', { name: 'AS-1 Headlamp on/off command, Asset' })).closest('[data-filetree-row]')!
    fireEvent.dragOver(row, { dataTransfer: { types: ['text/plain'], files: [] } })
    expect(row).not.toHaveAttribute('data-file-drop', 'active')
    drop(row, [textFile()])
    expect(await services.attachments.list('headlamp')).toEqual([])
    expect(screen.queryByRole('region', { name: 'File uploads' })).not.toBeInTheDocument()
  })
  it('rejects oversized and unsupported files but permits plain text without a MIME type', () => {
    expect(validateAttachment(new File([new Uint8Array(10 * 1024 * 1024 + 1)], 'big.pdf', { type: 'application/pdf' }))).toBe('tooLarge')
    expect(validateAttachment(new File(['x'], 'script.js', { type: 'text/javascript' }))).toBe('invalidType')
    expect(validateAttachment(new File(['x'], 'notes.txt'))).toBeUndefined()
  })
})
