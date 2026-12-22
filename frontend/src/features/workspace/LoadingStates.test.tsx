import { act, screen, waitFor, within } from '@testing-library/react'
import { describe, expect, it } from 'vitest'
import { ApiError } from '@/api/errors'
import { createMockItemApi } from '@/test/mocks/mockItemApi'
import { createMockProjectApi } from '@/test/mocks/mockProjectApi'
import { holdRequest } from '@/test/holdRequest'
import { renderApp } from '@/test/renderApp'

describe('initial loading states', () => {
  it('shows the archive skeleton until it knows the archive is empty', async () => {
    const projects = createMockProjectApi()
    const request = holdRequest(projects.list)
    projects.list = request.held
    const { user } = renderApp('/projects', createMockItemApi(), projects)
    expect(screen.getByRole('status', { name: 'Loading projects…' })).toBeVisible()
    await user.click(screen.getByRole('button', { name: 'Archive' }))
    expect(screen.queryByText('No archived projects.')).not.toBeInTheDocument()
    expect(screen.getByRole('status', { name: 'Loading projects…' })).toBeInTheDocument()

    await act(request.release)
    expect(await screen.findByText('No archived projects.')).toBeVisible()
    expect(screen.queryByRole('status', { name: 'Loading projects…' })).not.toBeInTheDocument()
  })

  it('replaces the tree placeholder with navigation after the initial response', async () => {
    const api = createMockItemApi()
    const request = holdRequest(api.items.list)
    api.items.list = request.held
    renderApp('/projects/headlamp', api)
    const tree = within(screen.getByRole('navigation', { name: 'Project elements' }))
    expect(await tree.findByRole('status', { name: 'Loading project elements…' })).toBeInTheDocument()
    expect(tree.queryByRole('link', { name: 'IT-1 Headlamp system, Item' })).not.toBeInTheDocument()
    await waitFor(() => expect(request.calls).toBeGreaterThan(0))

    await act(request.release)
    expect(await tree.findByRole('link', { name: 'IT-1 Headlamp system, Item' })).toBeVisible()
    expect(tree.queryByRole('status', { name: 'Loading project elements…' })).not.toBeInTheDocument()
  })

  it('replaces an entity placeholder with the editable form after loading', async () => {
    const api = createMockItemApi()
    const request = holdRequest(api.assets.get)
    api.assets.get = request.held
    renderApp('/projects/headlamp/assets/a-01', api)
    expect(await screen.findByRole('status', { name: 'Loading asset…' })).toBeInTheDocument()
    expect(screen.queryByRole('textbox', { name: /Name/ })).not.toBeInTheDocument()

    await act(request.release)
    expect(await screen.findByRole('textbox', { name: /Name/ })).toBeVisible()
    expect(screen.queryByRole('status', { name: 'Loading asset…' })).not.toBeInTheDocument()
  })

  it('clears both workspace skeletons when the project request fails', async () => {
    const projects = createMockProjectApi()
    const request = holdRequest(async () => { throw new ApiError(500, 'Offline') })
    projects.get = request.held
    renderApp('/projects/headlamp', createMockItemApi(), projects)
    expect(screen.getByRole('status', { name: 'Loading project…' })).toBeInTheDocument()
    expect(screen.getByRole('status', { name: 'Loading project elements…' })).toBeInTheDocument()

    await act(request.release)
    expect(await screen.findByRole('alert')).toHaveTextContent('The project could not be loaded')
    expect(screen.queryByRole('status', { name: /Loading project/ })).not.toBeInTheDocument()
    expect(screen.getByRole('button', { name: 'Retry' })).toBeVisible()
  })
})
