import { fireEvent, screen, waitFor, within } from '@testing-library/react'
import { describe, expect, it } from 'vitest'
import { createMockItemApi } from '../../api/mocks/mockItemApi'
import { renderApp } from '../../test/renderApp'

const project = '/projects/headlamp'
const tree = () => screen.getByRole('navigation', { name: 'Project elements' })
const location = () => screen.getByTestId('location')

/** Drags an item from the tree onto the delete zone, which only exists during the drag. */
async function dropOnDeleteZone(name: string) {
  const row = (await within(tree()).findByRole('link', { name })).closest('[data-filetree-row]')!
  fireEvent.dragStart(row)
  const zone = screen.getByText(`Drop here to delete ${name}`)
  fireEvent.dragOver(zone)
  fireEvent.drop(zone)
  return screen.findByRole('alertdialog', { name: `Delete "${name}"?` })
}

describe('delete zone of the tree', () => {
  it('deletes an item after the confirmation and leaves its pages', async () => {
    const { user, api } = renderApp(`${project}/damage-scenarios/ds-01`)

    const dialog = await dropOnDeleteZone('Headlamp system')
    await user.click(await within(dialog).findByRole('button', { name: 'Delete item' }))

    await waitFor(() => expect(location()).toHaveTextContent(/^\/projects\/headlamp$/))
    await expect(api.items.get('headlamp', 'i-01')).rejects.toMatchObject({ status: 404 })
    await waitFor(() => expect(within(tree()).queryByRole('link', { name: 'Headlamp system' })).not.toBeInTheDocument())
  })

  it('stays on the page of another item', async () => {
    const api = createMockItemApi()
    const extra = await api.items.create('headlamp', { name: 'Extra item', scope_type: 'ITEM' })
    const { user } = renderApp(`${project}/items/${extra.id}`, api)

    const dialog = await dropOnDeleteZone('Headlamp system')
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

    const dialog = await dropOnDeleteZone('Headlamp system')
    await user.click(await within(dialog).findByRole('button', { name: 'Delete item' }))

    await waitFor(() => expect(versions).toEqual([version]))
    expect(version).toEqual(expect.any(Number))
  })

  it('deletes nothing when the confirmation is cancelled', async () => {
    const { user, api } = renderApp(project)

    const dialog = await dropOnDeleteZone('Headlamp system')
    await user.click(within(dialog).getByRole('button', { name: 'Cancel' }))

    await waitFor(() => expect(screen.queryByRole('alertdialog')).not.toBeInTheDocument())
    expect(await api.items.get('headlamp', 'i-01')).toMatchObject({ name: 'Headlamp system' })
  })
})
