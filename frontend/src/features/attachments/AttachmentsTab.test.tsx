import { fireEvent, screen, waitFor, within } from '@testing-library/react'
import { describe, expect, it, vi } from 'vitest'
import { createMockAttachments } from '../../test/mocks/mockAttachments'
import { createMockItemApi } from '../../test/mocks/mockItemApi'
import { setupDockedWorkspace } from '../../test/dockedWorkspace'
import { renderApp } from '../../test/renderApp'

setupDockedWorkspace()
const page = '/projects/headlamp/assets/a-01'
const panel = () => within(screen.getByRole('region', { name: 'Attachments' }))
function api() { return { ...createMockItemApi(), attachments: createMockAttachments() } }

describe('attachments tab', () => {
  it('lists only the selected element, uploads files and confirms deletion', async () => {
    const services = api()
    const { user } = renderApp(page, services)
    expect(await screen.findByText('asset-notes.txt')).toBeVisible()
    expect(screen.queryByText('item-scope.txt')).not.toBeInTheDocument()
    expect(panel().getByText('Uploaded by Example author')).toBeVisible()
    expect(screen.queryByText('Supporting files')).not.toBeInTheDocument()
    const file = new File(['new document'], 'evidence.txt', { type: 'text/plain' })
    await user.upload(panel().getByLabelText('Choose attachment'), file)
    expect(await screen.findByText('evidence.txt')).toBeVisible()
    expect((await services.attachments.list('headlamp')).find((entry) => entry.name === 'evidence.txt')?.owner).toEqual({ type: 'assets', id: 'a-01' })
    await user.click(panel().getByRole('button', { name: 'Delete evidence.txt' }))
    await user.click(within(screen.getByRole('alertdialog')).getByRole('button', { name: 'Cancel' }))
    expect(screen.getByText('evidence.txt')).toBeVisible()
    await user.click(panel().getByRole('button', { name: 'Delete evidence.txt' }))
    await user.click(within(screen.getByRole('alertdialog')).getByRole('button', { name: 'Delete' }))
    await waitFor(() => expect(screen.queryByText('evidence.txt')).not.toBeInTheDocument())
  })
  it('switches to the project hierarchy and back without mixing element files', async () => {
    const { user } = renderApp(page, api())
    await screen.findByText('asset-notes.txt')
    await user.click(panel().getByRole('button', { name: 'Project tree' }))
    const tree = within(screen.getByRole('list', { name: 'Attachments by element' }))
    expect(tree.getByText('item-scope.txt')).toBeVisible()
    expect(tree.getAllByText('asset-notes.txt')).toHaveLength(1)
    await user.click(panel().getByRole('button', { name: 'This element' }))
    expect(screen.queryByText('item-scope.txt')).not.toBeInTheDocument()
    expect(panel().getByText('asset-notes.txt')).toBeVisible()
  })
  it('has an empty state and keeps archived projects read-only', async () => {
    const services = api()
    const project = await services.projects.get('headlamp')
    services.projects.get = async () => ({ ...project, archived: true })
    renderApp('/projects/headlamp/assets/a-02', services)
    expect(await screen.findByText('This element has no attachments yet.')).toBeVisible()
    expect(panel().queryByRole('button', { name: 'Upload file' })).not.toBeInTheDocument()
    await waitFor(() => expect(panel().getByRole('button', { name: 'Project tree' })).toBeVisible())
    fireEvent.click(panel().getByRole('button', { name: 'Project tree' }))
    expect(panel().queryByRole('button', { name: /Delete/ })).not.toBeInTheDocument()
  })
  it.each(['success', 'error'])('clears the upload %s when switching owners and keeps the selected view', async (result) => {
    const services = api()
    if (result === 'error') {
      services.attachments.upload = vi.fn<typeof services.attachments.upload>().mockRejectedValue(new Error('Upload failed'))
    }
    const { user } = renderApp(page, services)
    await panel().findByText('asset-notes.txt')
    await user.click(panel().getByRole('button', { name: 'Project tree' }))
    const message = result === 'success' ? 'File uploaded.' : 'The file could not be uploaded. Please try again.'
    await user.upload(panel().getByLabelText('Choose attachment'), new File(['x'], 'notes.txt', { type: 'text/plain' }))
    expect(await panel().findByText(message)).toBeVisible()

    await user.click(screen.getByRole('link', { name: 'AS-2 Body control ECU firmware, Asset' }))
    expect(panel().queryByText(message)).not.toBeInTheDocument()
    expect(panel().getByRole('button', { name: 'Project tree' })).toHaveAttribute('aria-pressed', 'true')
  })

  it('keeps the existing files when an upload fails', async () => {
    const services = api()
    services.attachments.upload = vi.fn<typeof services.attachments.upload>().mockRejectedValue(new Error('Upload failed'))
    const { user } = renderApp(page, services)
    await screen.findByText('asset-notes.txt')
    await user.upload(panel().getByLabelText('Choose attachment'), new File(['x'], 'failed.txt'))
    expect(await panel().findByRole('alert')).toHaveTextContent('The file could not be uploaded.')
    expect(panel().getByText('asset-notes.txt')).toBeVisible()
    expect(screen.queryByText('failed.txt')).not.toBeInTheDocument()
  })
})
