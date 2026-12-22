import { act, fireEvent, screen, waitFor, within } from '@testing-library/react'
import { describe, expect, it } from 'vitest'
import { ApiError } from '../../api/errors'
import { createMockItemApi } from '@/test/mocks/mockItemApi'
import { openBranches, openTree } from '../../test/openTree'
import { renderApp } from '../../test/renderApp'

const project = '/projects/headlamp'
const tree = () => screen.getByRole('navigation', { name: 'Project elements' })
const location = () => screen.getByTestId('location')

/** Drags an element from the tree onto the delete zone, which only exists during the drag. */
async function dropOnDeleteZone(name: string, type: string, confirmationName = name) {
  await openTree()
  const row = (await within(tree()).findByRole('link', { name: `${name}, ${type}` })).closest('[data-filetree-row]')!
  fireEvent.dragStart(row)
  const zone = screen.getByText('Delete')
  fireEvent.dragOver(zone)
  fireEvent.drop(zone)
  return screen.findByRole('alertdialog', { name: `Delete "${confirmationName}"?` })
}

describe('delete zone of the tree', () => {
  it('deletes an item after the confirmation and leaves its pages', async () => {
    const { user, api } = renderApp(`${project}/damage-scenarios/ds-01`)

    const dialog = await dropOnDeleteZone('IT-1 Headlamp system', 'Item', 'Headlamp system')
    await user.click(await within(dialog).findByRole('button', { name: 'Delete item' }))

    await waitFor(() => expect(location()).toHaveTextContent(/^\/projects\/headlamp$/))
    await expect(api.items.get('headlamp', 'i-01')).rejects.toMatchObject({ status: 404 })
    await waitFor(() => expect(within(tree()).queryByRole('link', { name: 'IT-1 Headlamp system, Item' })).not.toBeInTheDocument())
  })

  it('stays on the page of another item', async () => {
    const api = createMockItemApi()
    const extra = await api.items.create('headlamp', { name: 'Extra item', scope_type: 'ITEM' })
    const { user } = renderApp(`${project}/items/${extra.id}`, api)

    const dialog = await dropOnDeleteZone('IT-1 Headlamp system', 'Item', 'Headlamp system')
    await user.click(await within(dialog).findByRole('button', { name: 'Delete item' }))

    await waitFor(() => expect(screen.queryByRole('alertdialog')).not.toBeInTheDocument())
    expect(location()).toHaveTextContent(`${project}/items/${extra.id}`)
  })

  it('sends the version of the item, which the tree does not know', async () => {
    const api = createMockItemApi()
    const versions: (number | undefined)[] = []
    const remove = api.items.delete
    api.items.delete = (projectId, itemId, version) => {
      versions.push(version)
      return remove(projectId, itemId, version)
    }
    const { user } = renderApp(project, api)
    const { version } = await api.items.get('headlamp', 'i-01')

    const dialog = await dropOnDeleteZone('IT-1 Headlamp system', 'Item', 'Headlamp system')
    await user.click(await within(dialog).findByRole('button', { name: 'Delete item' }))

    await waitFor(() => expect(versions).toEqual([version]))
    expect(version).toEqual(expect.any(Number))
  })

  it('keeps the version loaded first when the item is refetched while the dialog is open', async () => {
    const api = createMockItemApi()
    const versions: (number | undefined)[] = []
    const remove = api.items.delete
    api.items.delete = (projectId, itemId, version) => {
      versions.push(version)
      return remove(projectId, itemId, version)
    }
    const { user, queryClient } = renderApp(project, api)
    const { version } = await api.items.get('headlamp', 'i-01')

    const dialog = await dropOnDeleteZone('IT-1 Headlamp system', 'Item', 'Headlamp system')
    const confirm = within(dialog).getByRole('button', { name: 'Delete item' })
    await waitFor(() => expect(confirm).toBeEnabled())
    // Someone else saves the item, and a refetch brings the new version into the cache.
    const updated = await api.items.update('headlamp', 'i-01', { name: 'Headlamp system' })
    act(() => queryClient.setQueryData(['projects', 'headlamp', 'items', 'i-01'], updated))
    await user.click(confirm)

    await waitFor(() => expect(versions).toEqual([version]))
    expect(updated.version).not.toBe(version)
  })

  it('deletes nothing when the confirmation is cancelled', async () => {
    const { user, api } = renderApp(project)

    const dialog = await dropOnDeleteZone('IT-1 Headlamp system', 'Item', 'Headlamp system')
    await user.click(within(dialog).getByRole('button', { name: 'Cancel' }))

    await waitFor(() => expect(screen.queryByRole('alertdialog')).not.toBeInTheDocument())
    expect(await api.items.get('headlamp', 'i-01')).toMatchObject({ name: 'Headlamp system' })
  })
})

const elements = [
  { service: 'assets', page: 'assets/a-01', id: 'a-01', name: 'AS-1 Headlamp on/off command', type: 'Asset', button: 'Delete asset', stays: 'DS-1 Headlamp turns off while driving at night, Damage scenario' },
  { service: 'damageScenarios', page: 'damage-scenarios/ds-01', id: 'ds-01', name: 'DS-1 Headlamp turns off while driving at night', type: 'Damage scenario', button: 'Delete damage scenario', stays: 'TS-1 Spoofed headlamp command on the CAN bus, Threat scenario' },
  { service: 'threatScenarios', page: 'threat-scenarios/ts-01', id: 'ts-01', name: 'TS-1 Spoofed headlamp command on the CAN bus', type: 'Threat scenario', button: 'Delete threat scenario', stays: 'AP-1 Compromised navigation ECU via cellular, Attack path' },
  { service: 'attackPaths', page: 'attack-paths/ap-01', id: 'ap-01', name: 'AP-1 Compromised navigation ECU via cellular', type: 'Attack path', button: 'Delete attack path', stays: 'TS-1 Spoofed headlamp command on the CAN bus, Threat scenario' },
] as const

describe.each(elements)('deleting from the tree: $name', ({ service, page, id, name, type, button, stays }) => {
  it('deletes it with its shown version, leaves its page and keeps the elements linked to it', async () => {
    const api = createMockItemApi()
    const { version } = await api[service].get('headlamp', id)
    const versions: (number | undefined)[] = []
    const remove = api[service].delete
    api[service].delete = (projectId: string, elementId: string, sent?: number) => { versions.push(sent); return remove(projectId, elementId, sent) }
    const { user } = renderApp(`${project}/${page}`, api)

    const dialog = await dropOnDeleteZone(name, type)
    const confirm = within(dialog).getByRole('button', { name: button })
    await waitFor(() => expect(confirm).toBeEnabled())
    await user.click(confirm)

    await waitFor(() => expect(location()).toHaveTextContent(`${project}/items/i-01`))
    expect(versions).toEqual([version])
    expect(screen.queryByRole('alertdialog')).not.toBeInTheDocument()
    await waitFor(() => {
      openBranches()
      expect(within(tree()).queryByRole('link', { name: `${name}, ${type}` })).not.toBeInTheDocument()
    })
    expect(within(tree()).getByRole('link', { name: stays })).toBeInTheDocument()
  })

  it('deletes nothing when the confirmation is cancelled', async () => {
    const { user, api } = renderApp(project)
    const dialog = await dropOnDeleteZone(name, type)
    await user.click(within(dialog).getByRole('button', { name: 'Cancel' }))

    await waitFor(() => expect(screen.queryByRole('alertdialog')).not.toBeInTheDocument())
    expect(await api[service].get('headlamp', id)).toMatchObject({ id })
  })

  it.each([
    [412, /^This element was changed in the meantime/],
    [500, /could not be deleted/],
  ])('keeps it and shows an error when the request fails with %i', async (status, message) => {
    const api = createMockItemApi()
    api[service].delete = () => Promise.reject(new ApiError(status, 'failed'))
    const { user } = renderApp(`${project}/${page}`, api)

    const dialog = await dropOnDeleteZone(name, type)
    const confirm = within(dialog).getByRole('button', { name: button })
    await waitFor(() => expect(confirm).toBeEnabled())
    await user.click(confirm)

    expect(await within(dialog).findByRole('alert')).toHaveTextContent(message)
    expect(location()).toHaveTextContent(`${project}/${page}`)
    await user.click(within(dialog).getByRole('button', { name: 'Cancel' }))
    expect(await within(tree()).findByRole('link', { name: `${name}, ${type}` })).toBeInTheDocument()
  })

  it('deletes the current version after a conflict once it was reloaded', async () => {
    const api = createMockItemApi()
    const current = await api[service].get('headlamp', id)
    const versions: (number | undefined)[] = []
    const remove = api[service].delete
    api[service].delete = (projectId: string, elementId: string, sent?: number) => {
      versions.push(sent)
      return sent === 41 ? Promise.reject(new ApiError(412, 'failed')) : remove(projectId, elementId, current.version)
    }
    Object.assign(api[service], { get: async () => ({ ...current, version: 41 }) })
    const { user } = renderApp(project, api)

    const dialog = await dropOnDeleteZone(name, type)
    const confirm = within(dialog).getByRole('button', { name: button })
    await waitFor(() => expect(confirm).toBeEnabled())
    // Someone else renamed it after the confirmation was opened.
    Object.assign(api[service], { get: async () => ({ ...current, version: 42, name: 'Renamed', title: 'Renamed' }) })
    await user.click(confirm)
    const reload = await within(dialog).findByRole('button', { name: 'Reload' })
    expect(confirm).toBeDisabled()

    await user.click(reload)
    expect(await screen.findByRole('alertdialog', { name: /Renamed"\?$/ })).toBeInTheDocument()
    expect(within(dialog).queryByRole('alert')).not.toBeInTheDocument()
    expect(versions).toEqual([41])
    await waitFor(() => expect(confirm).toBeEnabled())
    await user.click(confirm)

    await waitFor(() => expect(screen.queryByRole('alertdialog')).not.toBeInTheDocument())
    expect(versions).toEqual([41, 42])
  })

  it('cannot be confirmed until it could be loaded', async () => {
    const api = createMockItemApi()
    const get = api[service].get
    api[service].get = () => Promise.reject(new ApiError(500, 'failed'))
    const { user } = renderApp(project, api)

    const dialog = await dropOnDeleteZone(name, type)
    expect(await within(dialog).findByRole('alert')).toHaveTextContent('The element could not be loaded.')
    expect(within(dialog).getByRole('button', { name: button })).toBeDisabled()

    Object.assign(api[service], { get })
    await user.click(within(dialog).getByRole('button', { name: 'Retry' }))
    await waitFor(() => expect(within(dialog).getByRole('button', { name: button })).toBeEnabled())
  })
})

describe('deleting an element below an item', () => {
  it('deletes an element from "Unassigned" and stays on the page of another element', async () => {
    const { user, api } = renderApp(`${project}/assets/a-01`)
    const name = 'TS-3 Denial of service on the body control ECU'
    const threat = (await api.content.unassigned('headlamp', 'i-01')).find((node) => node.code === 'TS-3')!

    const dialog = await dropOnDeleteZone(name, 'Threat scenario')
    const confirm = within(dialog).getByRole('button', { name: 'Delete threat scenario' })
    await waitFor(() => expect(confirm).toBeEnabled())
    await user.click(confirm)

    await waitFor(() => expect(within(tree()).queryByRole('link', { name: `${name}, Threat scenario` })).not.toBeInTheDocument())
    await expect(api.threatScenarios.get('headlamp', threat.id)).rejects.toMatchObject({ status: 404 })
    expect(location()).toHaveTextContent(`${project}/assets/a-01`)
  })

  it('offers no dragging in an archived project', async () => {
    const api = createMockItemApi()
    const get = api.projects.get
    api.projects.get = async (projectId) => ({ ...await get(projectId), archived: true })
    renderApp(project, api)

    await openTree()
    expect(within(tree()).getByRole('link', { name: 'AS-1 Headlamp on/off command, Asset' })).toBeInTheDocument()
    expect(document.querySelectorAll('[draggable="true"]')).toHaveLength(0)
  })
})
