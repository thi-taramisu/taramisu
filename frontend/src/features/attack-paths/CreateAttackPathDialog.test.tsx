import { fireEvent, screen, waitFor, within } from '@testing-library/react'
import { describe, expect, it } from 'vitest'
import { createMockItemApi } from '@/test/mocks/mockItemApi'
import { openTree } from '../../test/openTree'
import { renderApp } from '../../test/renderApp'

const project = '/projects/headlamp'
const TS01 = 'TS-1 Spoofed headlamp command on the CAN bus'

const tree = () => screen.getByRole('navigation', { name: 'Project elements' })
const location = () => screen.getByTestId('location')

/** "Add threat scenario" once the owning item is known. */
async function addButton(dialog: HTMLElement) {
  const button = within(dialog).getByRole('button', { name: 'Add threat scenario' })
  await waitFor(() => expect(button).toBeEnabled())
  return button
}

async function openDialog(user: ReturnType<typeof renderApp>['user']) {
  await user.click(await within(tree()).findByRole('button', { name: 'New' }))
  await user.click(screen.getByRole('menuitem', { name: 'Attack path' }))
  return screen.getByRole('dialog', { name: 'New attack path' })
}

describe('create attack path', () => {
  it('starts with the item and threat scenario of the current page and creates the attack path below it', async () => {
    const { user, api } = renderApp(`${project}/threat-scenarios/ts-01`)
    const dialog = await openDialog(user)

    expect(within(dialog).getByLabelText('Item')).toHaveTextContent('Headlamp system')
    expect(await within(dialog).findByRole('button', { name: `Remove ${TS01}` })).toBeInTheDocument()
    await user.type(within(dialog).getByLabelText(/Name/), 'Replay via the OBD port')
    await user.click(within(dialog).getByRole('button', { name: 'Create & open' }))

    expect(await screen.findByRole('heading', { name: 'Replay via the OBD port, Attack path AP-4' })).toBeInTheDocument()
    expect(within(tree()).getByRole('link', { name: 'AP-4 Replay via the OBD port' })).toHaveAttribute('aria-current', 'page')
    const id = location().textContent!.split('/').at(-1)!
    expect((await api.attackPaths.relations('headlamp', id)).threatScenarios.map((ts) => ts.code)).toEqual(['TS-1'])
  })

  it('uses the parent from the tree context menu even when a different page is open', async () => {
    const { user, api } = renderApp(`${project}/items/i-01`)
    await openTree()
    const parent = within(tree()).getByRole('link', { name: TS01 })
    fireEvent.contextMenu(parent)
    await user.click(await screen.findByRole('menuitem', { name: 'New attack path' }))
    const dialog = await screen.findByRole('dialog', { name: 'New attack path' })
    expect(await within(dialog).findByText(`Appears in the tree under ${TS01}.`)).toBeVisible()
    await user.type(within(dialog).getByLabelText(/Name/), 'Created from the tree')
    await user.click(within(dialog).getByRole('button', { name: 'Create & open' }))
    await screen.findByRole('heading', { name: /Created from the tree/ })
    const id = location().textContent!.split('/').at(-1)!
    expect((await api.attackPaths.relations('headlamp', id)).threatScenarios.map((scenario) => scenario.id)).toEqual(['ts-01'])
  })

  it('lets viewers expand a branch without offering a create action', async () => {
    const services = createMockItemApi()
    const get = services.projects.get
    services.projects.get = async (...args) => ({ ...await get(...args), role: 'VIEWER' })
    const { user } = renderApp(`${project}/items/i-01`, services)
    await openTree()
    const parent = within(tree()).getByRole('link', { name: TS01 })
    fireEvent.contextMenu(parent)
    const menu = await screen.findByRole('menu', { name: TS01 })
    expect(within(menu).queryByRole('menuitem', { name: 'New attack path' })).not.toBeInTheDocument()
    await user.click(within(menu).getByRole('menuitem', { name: 'Collapse branch' }))
    const row = parent.closest('[data-filetree-row]')!
    expect(within(row as HTMLElement).getByRole('button', { name: `Expand ${TS01}` })).toBeVisible()
  })

  it('requires an explicit choice when the preselected threat scenario has disappeared', async () => {
    const services = createMockItemApi()
    const list = services.content.threatScenarios
    services.content.threatScenarios = async (...args) => (await list(...args)).filter(({ id }) => id !== 'ts-01')
    const { user, api } = renderApp(`${project}/threat-scenarios/ts-01`, services)
    const dialog = await openDialog(user)
    const initial = await api.content.attackPaths('headlamp', 'i-01')
    await user.type(within(dialog).getByLabelText(/Name/), 'Unassigned by choice')
    const submit = within(dialog).getByRole('button', { name: 'Create & open' })
    await user.click(submit)
    expect(await within(dialog).findByRole('alert')).toHaveTextContent('A selected link is unavailable')
    expect(await api.content.attackPaths('headlamp', 'i-01')).toEqual(initial)
    await user.click(within(dialog).getByRole('button', { name: 'Remove unavailable links' }))
    expect(within(dialog).getByText('Appears under “Unassigned” in Headlamp system.')).toBeVisible()
    await user.click(submit)
    await screen.findByRole('heading', { name: /Unassigned by choice/ })
    const id = location().textContent!.split('/').at(-1)!
    expect((await api.attackPaths.relations('headlamp', id)).threatScenarios).toEqual([])
  })

  it('links a threat scenario of the item from "Add threat scenario"', async () => {
    const { user } = renderApp(`${project}/items/i-01`)
    const dialog = await openDialog(user)

    await user.click(await addButton(dialog))
    await user.click(await screen.findByRole('option', { name: TS01 }))
    await user.type(within(dialog).getByLabelText(/Name/), 'Replay via the OBD port')
    await user.click(within(dialog).getByRole('button', { name: 'Create & open' }))

    expect(await screen.findByRole('heading', { name: 'Replay via the OBD port, Attack path AP-4' })).toBeInTheDocument()
  })

  it('offers the unassigned threat scenarios of the item as well', async () => {
    const { user } = renderApp(`${project}/items/i-01`)
    const dialog = await openDialog(user)

    await user.click(await addButton(dialog))

    expect(await screen.findByRole('option', { name: TS01 })).toBeInTheDocument()
    // TS-2 and TS-3 lead to no damage scenario, so they are in "Unassigned".
    expect(screen.getAllByRole('option', { name: /TS-2|TS-3/ })).toHaveLength(2)
  })

  it('finds long duplicate names and later codes without losing existing associations', async () => {
    const api = createMockItemApi()
    const list = api.content.threatScenarios
    const name = 'Repeated gateway threat scenario with a long diagnostic description'
    api.content.threatScenarios = async (projectId, itemId) => [
      ...await list(projectId, itemId),
      ...Array.from({ length: 1_000 }, (_, i) => ({ id: `synthetic-${i}`, code: `TS-${i + 4}`, name })),
    ]
    const { user } = renderApp(`${project}/threat-scenarios/ts-01`, api)
    const dialog = await openDialog(user)
    const trigger = await addButton(dialog)
    expect(await within(dialog).findByRole('button', { name: `Remove ${TS01}` })).toBeVisible()

    await user.click(trigger)
    let search = screen.getByRole('combobox', { name: 'Search by name or ID' })
    expect(search).toHaveFocus()
    expect(screen.getAllByRole('option')).toHaveLength(50)
    await user.type(search, 'no such threat{Enter}')
    expect(screen.getByText('No elements match your search.')).toBeVisible()
    await user.keyboard('{Escape}')
    await waitFor(() => expect(trigger).toHaveFocus())

    await user.click(trigger)
    search = screen.getByRole('combobox', { name: 'Search by name or ID' })
    await user.type(search, 'TS-100 GATEWAY')
    expect(screen.getByRole('option', { name: `TS-1002 ${name}` })).toBeVisible()
    await user.keyboard('{ArrowDown}{ArrowDown}{ArrowDown}{Enter}')
    expect(await within(dialog).findByRole('button', { name: `Remove TS-1002 ${name}` })).toBeVisible()
    expect(within(dialog).getByRole('button', { name: `Remove ${TS01}` })).toBeVisible()
    await waitFor(() => expect(trigger).toHaveFocus())
  })

  it('starts linked to an unassigned threat scenario of the page', async () => {
    const { user } = renderApp(`${project}/threat-scenarios/ts-02`)
    const dialog = await openDialog(user)

    expect(await within(dialog).findByRole('button', { name: /^Remove TS-2/ })).toBeInTheDocument()
    expect(within(dialog).getByText(/Appears in the tree under TS-2/)).toBeInTheDocument()
  })

  it('creates an attack path without links in "Unassigned" of the item', async () => {
    const { user, api } = renderApp(`${project}/items/i-01`)
    const dialog = await openDialog(user)
    await addButton(dialog)
    expect(within(dialog).getByText('Appears under “Unassigned” in Headlamp system.')).toBeInTheDocument()

    await user.type(within(dialog).getByLabelText(/Name/), 'Replay via the OBD port')
    await user.click(within(dialog).getByRole('button', { name: 'Create & open' }))

    expect(await screen.findByRole('heading', { name: /^Replay via the OBD port, Attack path/ })).toBeInTheDocument()
    const unassigned = within(await within(tree()).findByRole('list', { name: 'Attack paths in IT-1 Headlamp system' }))
    expect(unassigned.getByRole('link', { name: /Replay via the OBD port/ })).toHaveAttribute('aria-current', 'page')
    expect(await api.content.unassigned('headlamp', 'i-01')).toContainEqual(expect.objectContaining({ name: 'Replay via the OBD port' }))
  })

  it('shows an error and keeps the dialog open when creating fails', async () => {
    const api = createMockItemApi()
    api.attackPaths.create = () => Promise.reject(new Error('network'))
    const { user } = renderApp(`${project}/threat-scenarios/ts-01`, api)
    const dialog = await openDialog(user)

    await user.type(within(dialog).getByLabelText(/Name/), 'Replay via the OBD port')
    await within(dialog).findByRole('button', { name: `Remove ${TS01}` })
    await user.click(within(dialog).getByRole('button', { name: 'Create & open' }))

    expect(await within(dialog).findByRole('alert')).toHaveTextContent('The attack path could not be created. Please try again.')
  })
})

describe('create attack path from a Relations tab', () => {
  it('creates it linked to the threat scenario of the page', async () => {
    const { user, api } = renderApp(`${project}/threat-scenarios/ts-01/relations`)
    await user.click(within(await screen.findByRole('region', { name: 'Attack paths' })).getByRole('button', { name: 'Add attack path' }))
    const picker = within(await screen.findByRole('dialog', { name: 'Add attack path' }))
    await user.type(picker.getByRole('textbox'), 'Replay via the OBD port')
    await user.click(picker.getByRole('button', { name: 'Create "Replay via the OBD port" as new attack path…' }))

    const dialog = within(await screen.findByRole('dialog', { name: 'New attack path' }))
    expect(dialog.getByLabelText('Item')).toBeDisabled()
    expect(await dialog.findByRole('button', { name: `Remove ${TS01}` })).toBeInTheDocument()
    await user.click(dialog.getByRole('button', { name: 'Create & open' }))

    expect(await screen.findByRole('heading', { name: 'Replay via the OBD port, Attack path AP-4' })).toBeInTheDocument()
    expect((await api.threatScenarios.relations('headlamp', 'ts-01')).attackPaths.map((ap) => ap.code)).toEqual(['AP-1', 'AP-2', 'AP-4'])
  })
})

