import { setupDockedWorkspace } from '../../test/dockedWorkspace'
import { createMockAttachments } from '@/test/mocks/mockAttachments'
import { deferred } from '@/test/deferred'
import { notifications } from '@/test/notifications'
import { act, screen, waitFor, within } from '@testing-library/react'
import { describe, expect, it, vi } from 'vitest'
import { openTree } from '../../test/openTree'
import { renderApp } from '../../test/renderApp'
import { createMockItemApi } from '@/test/mocks/mockItemApi'
import { i18n } from '../../i18n'
import { ApiError } from '../../api/errors'

const project = '/projects/headlamp'

const tree = () => screen.getByRole('navigation', { name: 'Project elements' })
const location = () => screen.getByTestId('location')

async function openNewItemDialog(user: ReturnType<typeof renderApp>['user']) {
  await user.click(await within(tree()).findByRole('button', { name: 'New' }))
  await user.click(screen.getByRole('menuitem', { name: 'Item' }))
  return screen.getByRole('dialog', { name: 'New item' })
}

describe('sidebar tree', () => {
  it('reads the items and the elements below them from the item API', async () => {
    const api = createMockItemApi()
    const extra = await api.items.create('headlamp', { name: 'Extra item', scope_type: 'ITEM' })
    renderApp(project, api)

    expect(await within(tree()).findByRole('link', { name: /Extra item/ })).toHaveAttribute('href', `${project}/items/${extra.id}`)
    expect(within(tree()).getByRole('link', { name: 'IT-1 Headlamp system' })).toHaveAttribute('href', `${project}/items/i-01`)
    await openTree()
    expect(within(tree()).getByRole('link', { name: 'AP-2 Malicious device on the OBD-II connector' })).toBeInTheDocument()
  })

  it('shows an error instead of an empty "Unassigned" when its elements cannot be loaded', async () => {
    const api = createMockItemApi()
    api.content.unassigned = () => Promise.reject(new ApiError(500, 'server'))
    renderApp(project, api)

    expect(await screen.findByText('The elements could not be loaded.')).toBeInTheDocument()
  })

  it('shows the item without "Unassigned" when the item is gone meanwhile', async () => {
    const api = createMockItemApi()
    api.content.unassigned = () => Promise.reject(new ApiError(404, 'gone'))
    renderApp(project, api)

    expect(await within(tree()).findByRole('link', { name: 'IT-1 Headlamp system' })).toBeInTheDocument()
    expect(within(tree()).queryByRole('button', { name: /^Unassigned in/ })).not.toBeInTheDocument()
  })
})

describe('create item', () => {
  it('offers every element type in the "+ New" menu', async () => {
    const { user } = renderApp(project)

    await user.click(await within(tree()).findByRole('button', { name: 'New' }))

    for (const name of ['Item', 'Asset', 'Damage scenario', 'Threat scenario', 'Attack path']) {
      const entry = screen.getByRole('menuitem', { name })
      expect(entry).not.toHaveAttribute('aria-disabled')
      expect(entry).toHaveAccessibleDescription(/.+\.$/)
    }
    expect(screen.getByRole('menuitem', { name: 'Asset' })).toHaveAccessibleDescription('Object of value with cybersecurity properties to protect.')

    // The dialog explains the chosen type in more detail.
    await user.keyboard('a{Enter}')
    expect(await screen.findByRole('dialog', { name: 'New asset' })).toHaveAccessibleDescription(/^Object that has value or contributes to value\..*damage scenario\.$/)
  })

  it('requires a name', async () => {
    const { user, api } = renderApp(project)
    const dialog = await openNewItemDialog(user)

    await user.type(within(dialog).getByLabelText(/Name/), '   ')
    await user.click(within(dialog).getByRole('button', { name: 'Create & open' }))

    expect(within(dialog).getByLabelText(/Name/)).toHaveAccessibleDescription('Name is required.')
    expect(await api.items.list('headlamp')).toHaveLength(1)
    expect(location()).toHaveTextContent(project)
  })

  it('creates the item, shows it in the tree and opens its page', async () => {
    const { user, api } = renderApp(project)
    const dialog = await openNewItemDialog(user)

    await user.type(within(dialog).getByLabelText(/Name/), 'Charging Control Unit')
    await user.click(within(dialog).getByRole('radio', { name: 'Component WP-10-01' }))
    await user.selectOptions(within(dialog).getByLabelText('Lifecycle phase'), 'Product development')
    await user.click(within(dialog).getByRole('button', { name: 'Create & open' }))

    expect(await screen.findByRole('heading', { name: 'Charging Control Unit, Item IT-2' })).toBeInTheDocument()
    expect(screen.queryByRole('dialog')).not.toBeInTheDocument()
    const created = (await api.items.list('headlamp')).find((item) => item.name === 'Charging Control Unit')!
    expect(created).toMatchObject({ scope_type: 'COMPONENT', lifecycle_phase: 'Product development' })
    expect(location()).toHaveTextContent(`${project}/items/${created.id}`)
    expect(within(tree()).getByRole('link', { name: /Charging Control Unit/ })).toHaveAttribute('aria-current', 'page')
  })

  it('explains the selected scope type and lifecycle phase, starting with the defaults again when reopened', async () => {
    const { user } = renderApp(project)
    let dialog = await openNewItemDialog(user)

    const scopes = within(within(dialog).getByRole('radiogroup', { name: 'Scope type' }))
    const item = scopes.getByRole('radio', { name: 'Item WP-09-01' })
    const component = scopes.getByRole('radio', { name: 'Component WP-10-01' })
    expect(item).toBeChecked()
    expect(item).toHaveAccessibleDescription('A complete vehicle function with all its components.')
    expect(component).toHaveAccessibleDescription('A single part that is assessed on its own.')
    const phase = within(dialog).getByLabelText('Lifecycle phase')
    expect(phase).toHaveAccessibleDescription(/being defined/)

    // The example comes first, then the scope types are one stop in the tab order and chosen with the arrow keys; the phase follows.
    await user.click(within(dialog).getByLabelText(/Name/))
    await user.tab()
    expect(within(dialog).getByRole('button', { name: 'Example of item and component' })).toHaveFocus()
    await user.tab()
    expect(item).toHaveFocus()
    // Held like a real key press: the radio group selects the item that gets the focus while an arrow key is down.
    await user.keyboard('{ArrowRight>}')
    await waitFor(() => expect(component).toBeChecked())
    await user.keyboard('{/ArrowRight}')
    expect(component).toHaveFocus()
    await user.tab()
    expect(phase).toHaveFocus()
    await user.selectOptions(phase, 'Post-development')
    expect(phase).toHaveAccessibleDescription(/in production, in use/)

    await user.click(within(dialog).getByRole('button', { name: 'Cancel' }))
    dialog = await openNewItemDialog(user)
    expect(within(dialog).getByLabelText('Lifecycle phase')).toHaveValue('Concept')
    expect(within(dialog).getByLabelText('Lifecycle phase')).toHaveAccessibleDescription(/being defined/)
    expect(within(dialog).getByRole('radio', { name: 'Item WP-09-01' })).toBeChecked()
  })

  it('shows an example of item and component next to the scope type and closes it without the dialog', async () => {
    const { user } = renderApp(project)
    const dialog = await openNewItemDialog(user)

    await user.click(within(dialog).getByRole('button', { name: 'Example of item and component' }))
    expect(await screen.findByText('The headlamp system with its control unit, switch and lamps is assessed as a whole.')).toBeVisible()
    expect(screen.getByText('Only the headlamp control unit is assessed on its own.')).toBeVisible()
    await user.keyboard('{Escape}')
    await waitFor(() => expect(screen.queryByText(/^The headlamp system/)).not.toBeInTheDocument())
    expect(screen.getByRole('dialog', { name: 'New item' })).toBeInTheDocument()
  })

  it('keeps the dialog open with "Create & add another"', async () => {
    const { user } = renderApp(project)
    const dialog = await openNewItemDialog(user)

    await user.type(within(dialog).getByLabelText(/Name/), 'Telematics unit')
    await user.click(within(dialog).getByRole('button', { name: 'Create & add another' }))

    // The modal hides the rest of the page from assistive technology, hence `hidden`.
    const hiddenTree = screen.getByRole('navigation', { name: 'Project elements', hidden: true })
    expect(await within(hiddenTree).findByRole('link', { name: /Telematics unit/, hidden: true })).toBeInTheDocument()
    expect(within(dialog).getByLabelText(/Name/)).toHaveValue('')
    expect(within(dialog).getByRole('status')).toHaveTextContent('Telematics unit created.')
    expect(location()).toHaveTextContent(new RegExp(`^${project}$`))
  })
})

describe('delete item', () => {
  it('names the item and what is deleted with it, and keeps it on cancel', async () => {
    const { user, api } = renderApp(`${project}/items/i-01`)

    await user.click(await screen.findByRole('button', { name: 'Delete item' }))
    const dialog = screen.getByRole('alertdialog', { name: 'Delete "Headlamp system"?' })
    expect(dialog).toHaveTextContent('This also deletes its 4 assets, 1 damage scenario, 3 threat scenarios, and 3 attack paths.')
    await user.click(within(dialog).getByRole('button', { name: 'Cancel' }))

    expect(screen.queryByRole('alertdialog')).not.toBeInTheDocument()
    expect(await api.items.list('headlamp')).toHaveLength(1)
  })

  it('deletes the item, removes it from the tree and returns to the project', async () => {
    const { user, api } = renderApp(`${project}/items/i-01/assets`)

    await user.click(await screen.findByRole('button', { name: 'Delete item' }))
    await user.click(within(screen.getByRole('alertdialog')).getByRole('button', { name: 'Delete item' }))

    expect(await screen.findByText('No project elements yet.')).toBeInTheDocument()
    await waitFor(() => expect(location()).toHaveTextContent(new RegExp(`^${project}$`)))
    expect(await api.items.list('headlamp')).toEqual([])
  })

  it('keeps Delete disabled until the elements below the item could be loaded', async () => {
    const api = createMockItemApi()
    const children = api.content.children
    let failing = true
    api.content.children = (projectId, itemId) =>
      failing ? Promise.reject(new Error('network')) : children(projectId, itemId)
    const { user } = renderApp(`${project}/items/i-01`, api)

    await user.click(await screen.findByRole('button', { name: 'Delete item' }))
    const dialog = screen.getByRole('alertdialog')
    expect(await within(dialog).findByRole('alert')).toHaveTextContent('could not be loaded')
    expect(within(dialog).getByRole('button', { name: 'Delete item' })).toBeDisabled()
    // The unassigned elements are loaded, but counting only them would leave out the assets and the rest.
    expect(within(dialog).queryByText(/This also deletes/)).not.toBeInTheDocument()

    failing = false
    await user.click(within(dialog).getByRole('button', { name: 'Retry' }))
    expect(await within(dialog).findByText(/4 assets, 1 damage scenario, 3 threat scenarios, and 3 attack paths/)).toBeInTheDocument()
    expect(within(dialog).getByRole('button', { name: 'Delete item' })).toBeEnabled()
  })

  it('counts an element shown below several parents once', async () => {
    const api = createMockItemApi()
    // DS-1 with TS-1, AP-1 and AP-2 below it is now shown below AS-1 and AS-2.
    await api.damageScenarios.linkAsset('headlamp', 'ds-01', 'a-02', ['I'])
    const { user } = renderApp(`${project}/items/i-01`, api)

    await user.click(await screen.findByRole('button', { name: 'Delete item' }))
    expect(await within(screen.getByRole('alertdialog')).findByText(/4 assets, 1 damage scenario, 3 threat scenarios, and 3 attack paths/)).toBeInTheDocument()
  })

  it('names the unassigned elements of an item without assets', async () => {
    const api = createMockItemApi()
    const extra = await api.items.create('headlamp', { name: 'Extra item', scope_type: 'ITEM' })
    await api.damageScenarios.create('headlamp', { item_definition_id: extra.id, title: 'Glare', asset_properties: [] })
    const { user } = renderApp(`${project}/items/${extra.id}`, api)

    await user.click(await screen.findByRole('button', { name: 'Delete item' }))
    const dialog = screen.getByRole('alertdialog', { name: 'Delete "Extra item"?' })
    expect(await within(dialog).findByText(/This also deletes its 1 damage scenario\. /)).toBeInTheDocument()
  })

  it('names what is deleted in the chosen language', async () => {
    await i18n.changeLanguage('de')
    const { user } = renderApp(`${project}/items/i-01`)

    await user.click(await screen.findByRole('button', { name: 'Item löschen' }))
    expect(await within(screen.getByRole('alertdialog')).findByText(/Dabei werden auch 4 Assets, 1 Schadensszenario, 3 Bedrohungsszenarien und 3 Angriffspfade des Items gelöscht\./)).toBeInTheDocument()
  })

  it('deletes an item with nothing below it without a warning', async () => {
    const api = createMockItemApi()
    const extra = await api.items.create('headlamp', { name: 'Extra item', scope_type: 'ITEM' })
    const { user } = renderApp(`${project}/items/${extra.id}`, api)

    await user.click(await screen.findByRole('button', { name: 'Delete item' }))
    const dialog = screen.getByRole('alertdialog', { name: 'Delete "Extra item"?' })
    await waitFor(() => expect(within(dialog).getByRole('button', { name: 'Delete item' })).toBeEnabled())
    expect(dialog).not.toHaveTextContent('This also deletes')
    expect(within(dialog).queryByRole('alert')).not.toBeInTheDocument()
  })
})

describe('item page', () => {
  it('saves the same form from the header and keeps both controls in sync', async () => {
    const api = createMockItemApi()
    const originalUpdate = api.items.update
    const response = deferred()
    const update = vi.spyOn(api.items, 'update').mockImplementation(async (...args) => {
      await response.promise
      return originalUpdate(...args)
    })
    const { user } = renderApp(`${project}/items/i-01`, api)

    const header = await screen.findByRole('button', { name: 'Changes saved' })
    expect(header).toBeDisabled()
    expect(header).toHaveAccessibleDescription('There are no unsaved changes.')
    expect(screen.getByRole('button', { name: 'Saved' })).toBeDisabled()

    const name = screen.getByRole('textbox', { name: 'Name' })
    await user.type(name, ' v2')
    const footer = screen.getByRole('button', { name: 'Save' })
    expect(footer).toBeEnabled()
    await user.click(screen.getByRole('button', { name: 'Save changes' }))
    expect(update).toHaveBeenCalledOnce()
    expect(screen.getByRole('button', { name: 'Saving changes…' })).toBeDisabled()
    expect(screen.getByRole('button', { name: 'Saving…' })).toBeDisabled()

    await act(() => response.release())
    expect(await screen.findByRole('button', { name: 'Changes saved' })).toBeDisabled()
    expect(screen.getByRole('button', { name: 'Saved' })).toBeDisabled()
    expect((await api.items.get('headlamp', 'i-01')).name).toBe('Headlamp system v2')
  })

  it('focuses a save conflict after submitting from the header and preserves the draft', async () => {
    const api = createMockItemApi()
    api.items.update = async () => { throw new ApiError(412, 'Conflict') }
    const { user } = renderApp(`${project}/items/i-01`, api)

    const name = await screen.findByRole('textbox', { name: 'Name' })
    await user.type(name, ' draft')
    await user.click(screen.getByRole('button', { name: 'Save changes' }))

    const error = await screen.findByRole('alert')
    expect(error).toHaveTextContent(/record has changed/i)
    await waitFor(() => expect(error).toHaveFocus())
    expect(name).toHaveValue('Headlamp system draft')
    expect(screen.getByRole('button', { name: 'Next: Assets' })).toBeDisabled()
  })

  it('shows the type label and name in the header', async () => {
    renderApp(`${project}/items/i-01`)

    const header = (await screen.findByRole('heading', { name: 'Headlamp system, Item IT-1' })).parentElement!
    expect(within(header).getByText('Item IT-1')).toBeInTheDocument()
  })

  it('shows a not-found state for unknown items', async () => {
    renderApp(`${project}/items/unknown`)

    expect(await screen.findByRole('heading', { name: 'Item not found' })).toBeInTheDocument()
    expect(screen.getByRole('link', { name: 'Back to project' })).toHaveAttribute('href', project)
    expect(screen.queryByRole('navigation', { name: 'Item tabs' })).not.toBeInTheDocument()
  })

  it('edits and saves the definition', async () => {
    const { user, api } = renderApp(`${project}/items/i-01`)

    const boundary = await screen.findByLabelText(/Boundary/)
    expect(screen.getByLabelText(/Name/)).toHaveValue('Headlamp system')
    expect(screen.getByLabelText(/Functions/)).toHaveDisplayValue(/high beam/)
    expect(screen.getByLabelText(/Operational environment/)).toHaveDisplayValue(/OBD-II/)
    expect(screen.getByRole('button', { name: 'Saved' })).toBeDisabled()

    await user.clear(boundary)
    await user.type(boundary, 'Lamps only')
    await user.click(screen.getByRole('button', { name: 'Save' }))

    expect((await notifications().findAllByText(/^Item .+ saved$/)).at(-1)).toBeInTheDocument()
    expect((await api.items.get('headlamp', 'i-01')).boundary).toBe('Lamps only')
  })

  it('edits the scope type and lifecycle phase, and clears the phase', async () => {
    const { user, api } = renderApp(`${project}/items/i-01`)

    const component = await screen.findByRole('radio', { name: 'Component WP-10-01' })
    const phase = screen.getByLabelText('Lifecycle phase')
    expect(screen.getByRole('radio', { name: 'Item WP-09-01' })).toBeChecked()
    expect(screen.getByRole('radio', { name: 'Item WP-09-01' })).toHaveAccessibleDescription('A complete vehicle function with all its components.')
    expect(component).toHaveAccessibleDescription('A single part that is assessed on its own.')
    expect(phase).toHaveValue('Concept')
    expect(phase).toHaveAccessibleDescription(/being defined/)

    await user.click(screen.getByText('WP-10-01'))
    expect(component).toBeChecked()
    await user.selectOptions(phase, 'Product development')
    expect(phase).toHaveAccessibleDescription(/designed, implemented and tested/)
    await user.click(screen.getByRole('button', { name: 'Save' }))
    expect((await notifications().findAllByText(/^Item .+ saved$/)).at(-1)).toBeInTheDocument()
    const saved = await api.items.get('headlamp', 'i-01')
    expect([saved.scope_type, saved.lifecycle_phase]).toEqual(['COMPONENT', 'Product development'])

    await user.selectOptions(phase, 'Not set')
    expect(phase).toHaveAccessibleDescription('The phase the item is currently in.')
    await user.click(screen.getByRole('button', { name: 'Save' }))
    await waitFor(async () => expect((await api.items.get('headlamp', 'i-01')).lifecycle_phase).toBeNull())
  })

  it('keeps the scope type cards unchangeable in an archived project', async () => {
    const api = createMockItemApi()
    const get = api.projects.get
    api.projects.get = async (projectId) => ({ ...await get(projectId), archived: true })
    const { user } = renderApp(`${project}/items/i-01`, api)

    const component = await screen.findByRole('radio', { name: 'Component WP-10-01' })
    await waitFor(() => expect(component).toBeDisabled())
    await user.click(screen.getByText('WP-10-01'))
    expect(component).not.toBeChecked()
    expect(screen.getByRole('radio', { name: 'Item WP-09-01' })).toBeChecked()
  })

  it('edits the optional fields, which are not marked as required', async () => {
    const { user, api } = renderApp(`${project}/items/i-01`)

    const specs = await screen.findByLabelText('Cybersecurity specifications (WP-10-01)')
    const unstructured = screen.getByLabelText('Item definition (unstructured, WP-09-01)')
    expect(screen.getByLabelText('Architectural design')).toHaveValue('')
    expect(screen.getByLabelText('Boundary')).toBeInTheDocument()

    await user.type(unstructured, 'Imported definition')
    await user.type(specs, 'Lamp ECU specification v2')
    await user.type(screen.getByLabelText('Architectural design'), 'Lamp ECU on CAN')
    await user.click(screen.getByRole('button', { name: 'Save' }))

    expect((await notifications().findAllByText(/^Item .+ saved$/)).at(-1)).toBeInTheDocument()
    const saved = await api.items.get('headlamp', 'i-01')
    expect([saved.item_definition_wp_09_01, saved.cybersecurity_specs_wp_10_01, saved.architectural_design]).toEqual([
      'Imported definition',
      'Lamp ECU specification v2',
      'Lamp ECU on CAN',
    ])

    await user.clear(specs)
    await user.click(screen.getByRole('button', { name: 'Save' }))
    await waitFor(async () => expect((await api.items.get('headlamp', 'i-01')).cybersecurity_specs_wp_10_01).toBeNull())
  })

  it('keeps a lifecycle phase that is not one of the offered phases', async () => {
    const api = createMockItemApi()
    await api.items.update('headlamp', 'i-01', { lifecycle_phase: 'Production' })
    const { user } = renderApp(`${project}/items/i-01`, api)

    const boundary = await screen.findByLabelText(/Boundary/)
    expect(screen.getByLabelText('Lifecycle phase')).toHaveDisplayValue('Production')
    expect(screen.getByLabelText('Lifecycle phase')).toHaveAccessibleDescription('The phase the item is currently in.')
    await user.type(boundary, ' and wiring')
    await user.click(screen.getByRole('button', { name: 'Save' }))

    expect((await notifications().findAllByText(/^Item .+ saved$/)).at(-1)).toBeInTheDocument()
    expect((await api.items.get('headlamp', 'i-01')).lifecycle_phase).toBe('Production')
  })

  it('does not save a definition without a name', async () => {
    const { user, api } = renderApp(`${project}/items/i-01`)

    await user.clear(await screen.findByLabelText(/Name/))
    await user.click(screen.getByRole('button', { name: 'Save' }))

    expect(screen.getByLabelText(/Name/)).toHaveAccessibleDescription('Name is required.')
    expect((await api.items.get('headlamp', 'i-01')).name).toBe('Headlamp system')
  })

  it('saves a draft without completeness fields and explains their purpose', async () => {
    const { user, api } = renderApp(`${project}/items/i-01`)

    await user.clear(await screen.findByLabelText('Boundary'))
    await user.click(screen.getByRole('button', { name: 'Save' }))

    expect(screen.getByLabelText('Boundary')).not.toBeRequired()
    expect(screen.getByLabelText('Boundary')).toHaveAccessibleDescription('For a complete definition')
    expect(screen.getByLabelText('Name')).toBeRequired()
    expect((await notifications().findAllByText(/^Item .+ saved$/)).at(-1)).toBeInTheDocument()
    expect((await api.items.get('headlamp', 'i-01')).boundary).toBeNull()
  })

  describe('attachments in the docked sidebar', () => {
    setupDockedWorkspace()
    it('moves supporting files from the definition into the Attachments tab', async () => {
      renderApp(`${project}/items/i-01`, { ...createMockItemApi(), attachments: createMockAttachments() })
      const files = await screen.findByRole('region', { name: 'Attachments' })
      expect(await within(files).findByText('item-scope.txt')).toBeInTheDocument()
      expect(screen.queryByRole('region', { name: /Supporting files/ })).not.toBeInTheDocument()
    })
  })

  it('shows the asset count in the tab label and the assets of the item', async () => {
    const { user } = renderApp(`${project}/items/i-01/assets`)

    const tabs = await screen.findByRole('navigation', { name: 'Item tabs' })
    expect(await within(tabs).findByRole('link', { name: 'Assets 4' })).toHaveAttribute('aria-current', 'page')
    const section = await screen.findByRole('region', { name: 'Assets' })
    const row = (await within(section).findByRole('link', { name: 'Headlamp on/off command' })).closest('li')!
    expect(within(row).getByText('AS-1')).toBeInTheDocument()
    expect(within(row).getByText('4')).toBeInTheDocument()

    await user.click(screen.getByRole('link', { name: 'Definition' }))
    expect(await screen.findByLabelText(/Boundary/)).toBeInTheDocument()
  })

  it('shows the risks grouped per asset', async () => {
    renderApp(`${project}/items/i-01/risks`)

    const table = await screen.findByRole('table')
    expect(within(table).getByRole('rowheader', { name: /AS-1 Headlamp on\/off command/ })).toBeInTheDocument()
    expect(within(table).getAllByRole('link', { name: /TS-1 Spoofed headlamp command/ })[0]).toHaveAttribute(
      'href',
      `${project}/threat-scenarios/ts-01`,
    )
    expect(within(table).getAllByText('Risk 4').length).toBeGreaterThan(0)
  })

  it('shows an empty state for risks of a new item', async () => {
    const { user } = renderApp(project)
    const dialog = await openNewItemDialog(user)
    await user.type(within(dialog).getByLabelText(/Name/), 'Empty item')
    await user.click(within(dialog).getByRole('button', { name: 'Create & open' }))

    await user.click(await screen.findByRole('link', { name: 'Risks' }))

    expect(await screen.findByText(/No risks yet/)).toBeInTheDocument()
    expect(screen.getByRole('link', { name: 'Assets 0' })).toBeInTheDocument()
  })

  it('keeps the review tab as a placeholder', async () => {
    renderApp(`${project}/items/i-01/review`)

    expect(await screen.findByText('Review: not implemented yet')).toBeInTheDocument()
  })
})

describe('review findings', () => {
  it('creates and opens the item when Enter is pressed in the name field', async () => {
    const { user } = renderApp(project)
    const dialog = await openNewItemDialog(user)

    await user.type(within(dialog).getByLabelText(/Name/), 'Gateway{Enter}')

    expect(await screen.findByRole('heading', { name: 'Gateway, Item IT-2' })).toBeInTheDocument()
    expect(screen.queryByRole('dialog')).not.toBeInTheDocument()
  })

  it('announces a missing name', async () => {
    const { user } = renderApp(project)
    const dialog = await openNewItemDialog(user)

    expect(within(dialog).getByLabelText(/Name/)).toBeRequired()
    await user.click(within(dialog).getByRole('button', { name: 'Create & open' }))

    expect(within(dialog).getByRole('alert')).toHaveTextContent('Name is required.')
  })

  it('cannot be closed while the item is being created', async () => {
    const api = createMockItemApi()
    api.items.create = () => new Promise(() => {})
    const { user } = renderApp(project, api)
    const dialog = await openNewItemDialog(user)

    await user.type(within(dialog).getByLabelText(/Name/), 'Slow item')
    await user.click(within(dialog).getByRole('button', { name: 'Create & open' }))
    await user.keyboard('{Escape}')

    expect(screen.getByRole('dialog', { name: 'New item' })).toBeInTheDocument()
    expect(within(dialog).getByRole('button', { name: 'Cancel' })).toBeDisabled()
  })

  it('returns focus to the New button after Cancel', async () => {
    const { user } = renderApp(project)
    const dialog = await openNewItemDialog(user)

    await user.click(within(dialog).getByRole('button', { name: 'Cancel' }))

    expect(screen.queryByRole('dialog')).not.toBeInTheDocument()
    expect(within(tree()).getByRole('button', { name: 'New' })).toHaveFocus()
  })

  it('keeps the page usable after the dialog opened from the menu is closed', async () => {
    const { user } = renderApp(project)
    const dialog = await openNewItemDialog(user)

    await user.click(within(dialog).getByRole('button', { name: 'Cancel' }))
    await user.click(within(tree()).getByRole('link', { name: 'IT-1 Headlamp system' }))

    expect(await screen.findByRole('heading', { name: 'Headlamp system, Item IT-1' })).toBeInTheDocument()
  })

  it('shows a toast after saving a name with surrounding spaces', async () => {
    const { user, api } = renderApp(`${project}/items/i-01`)

    const name = await screen.findByLabelText(/Name/)
    await user.clear(name)
    await user.type(name, '  Front lighting  ')
    await user.click(screen.getByRole('button', { name: 'Save' }))

    expect((await notifications().findAllByText(/^Item .+ saved$/)).at(-1)).toBeInTheDocument()
    expect(screen.getByRole('button', { name: 'Saved' })).toBeDisabled()
    expect((await api.items.get('headlamp', 'i-01')).name).toBe('Front lighting')
  })

  it('keeps the item page when a refetch of the loaded item fails', async () => {
    const api = createMockItemApi()
    const { user } = renderApp(`${project}/items/i-01`, api)

    const boundary = await screen.findByLabelText(/Boundary/)
    await user.type(boundary, ' saved')
    // The save invalidates the item; its refetch fails, but the loaded data is still valid.
    api.items.get = () => Promise.reject(new Error('network'))
    await user.click(screen.getByRole('button', { name: 'Save' }))

    expect((await notifications().findAllByText(/^Item .+ saved$/)).at(-1)).toBeInTheDocument()
    expect(await screen.findByRole('alert')).toHaveTextContent('could not be refreshed')
    expect(screen.getByLabelText(/Boundary/)).toHaveDisplayValue(/ saved$/)
  })

  it('keeps the add asset dialog open and shows an error when adding fails', async () => {
    const api = createMockItemApi()
    api.content.addAsset = () => Promise.reject(new Error('network'))
    const { user } = renderApp(`${project}/items/i-01/assets`, api)

    await user.click(await screen.findByRole('button', { name: 'Add asset' }))
    const dialog = screen.getByRole('dialog')
    await user.type(within(dialog).getByLabelText(/Name/), 'LED driver')
    await user.click(within(dialog).getByRole('button', { name: 'Create & open' }))

    expect(await within(dialog).findByRole('alert')).toHaveTextContent('could not be created')
    expect(within(dialog).getByLabelText(/Name/)).toHaveDisplayValue('LED driver')
    expect(screen.getByRole('dialog')).toBeInTheDocument()
  })

  it('shows an error instead of an empty table when the risks cannot be loaded', async () => {
    const api = createMockItemApi()
    api.content.risks = () => Promise.reject(new Error('network'))
    renderApp(`${project}/items/i-01/risks`, api)

    expect(await screen.findByRole('alert')).toHaveTextContent('could not be loaded')
  })

  it('still shows the tree when the elements below one item cannot be loaded', async () => {
    const api = createMockItemApi()
    const extra = await api.items.create('headlamp', { name: 'Extra item', scope_type: 'ITEM' })
    const children = api.content.children
    api.content.children = (projectId, itemId) =>
      itemId === extra.id ? Promise.reject(new Error('gone')) : children(projectId, itemId)
    renderApp(project, api)

    expect(await within(tree()).findByRole('link', { name: `${extra.display_id} Extra item` })).toBeInTheDocument()
    expect(within(tree()).getByRole('link', { name: 'IT-1 Headlamp system' })).toBeInTheDocument()
  })
})

describe('project from the backend', () => {
  const battery = '/projects/battery-security'

  it('opens the workspace with the items of the project and offers every element type in the "+ New" menu', async () => {
    const api = createMockItemApi()
    const item = await api.items.create('battery-security', { name: 'Battery ECU', scope_type: 'ITEM' })
    const { user } = renderApp(battery, api)

    expect(await within(tree()).findByRole('link', { name: `${item.display_id} Battery ECU` })).toHaveAttribute('href', `${battery}/items/${item.id}`)
    await user.click(within(tree()).getByRole('button', { name: 'New' }))
    const names = ['Item', 'Asset', 'Damage scenario', 'Threat scenario', 'Attack path']
    const entries = screen.getAllByRole('menuitem')
    expect(entries).toHaveLength(names.length)
    entries.forEach((entry, index) => expect(entry).toHaveAccessibleName(names[index]))
  })

  it('names what is deleted with the item, since the frontend loads every element type of the project', async () => {
    const api = createMockItemApi()
    const item = await api.items.create('battery-security', { name: 'Battery ECU', scope_type: 'ITEM' })
    await api.content.addAsset('battery-security', item.id, { name: 'Cell voltages', properties: ['I'] })
    await api.threatScenarios.create('battery-security', { item_definition_id: item.id, title: 'Forged cell voltages', damage_scenario_ids: [] })
    const { user } = renderApp(`${battery}/items/${item.id}`, api)

    await user.click(await screen.findByRole('button', { name: 'Delete item' }))
    const dialog = screen.getByRole('alertdialog', { name: 'Delete "Battery ECU"?' })
    await waitFor(() => expect(dialog).toHaveTextContent(/This also deletes its .*1 asset.*1 threat scenario.*This cannot be undone\./))
    await user.click(within(dialog).getByRole('button', { name: 'Delete item' }))
    await waitFor(async () => expect(await api.items.list('battery-security')).toEqual([]))
  })

  it('shows the assets of the item with scenario totals but no component, and Risks as a placeholder', async () => {
    const api = createMockItemApi()
    const item = await api.items.create('battery-security', { name: 'Battery ECU', scope_type: 'ITEM' })
    await api.content.addAsset('battery-security', item.id, { name: 'Cell voltages', properties: ['I'] })
    const { user } = renderApp(`${battery}/items/${item.id}/assets`, { ...api, content: { ...api.content, risks: undefined } })

    const section = within(await screen.findByRole('region', { name: 'Assets' }))
    const row = (await section.findByRole('link', { name: 'Cell voltages' })).closest('li')!
    expect(within(row).getByLabelText('Properties I')).toBeInTheDocument()
    expect(row).toHaveTextContent(/Damage scenarios\s*0/)
    expect(row).toHaveTextContent(/Threat scenarios\s*0/)
    expect(within(row).queryByText('Component / interface')).not.toBeInTheDocument()
    expect(screen.getByRole('link', { name: 'Assets 1' })).toBeInTheDocument()
    expect(screen.getByRole('button', { name: 'Add asset' })).toBeInTheDocument()
    await user.click(screen.getByRole('link', { name: 'Risks' }))
    expect(await screen.findByText('Risks: not implemented yet')).toBeInTheDocument()
  })
})
