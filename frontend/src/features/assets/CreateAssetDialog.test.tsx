import { screen, waitFor, within } from '@testing-library/react'
import { describe, expect, it, vi } from 'vitest'
import { createMockItemApi } from '@/test/mocks/mockItemApi'
import { openTree } from '../../test/openTree'
import { renderApp } from '../../test/renderApp'
import { findSimilarAsset } from './similarAsset'

const project = '/projects/headlamp'
const tree = () => screen.getByRole('navigation', { name: 'Project elements' })

async function openNewAssetDialog(user: ReturnType<typeof renderApp>['user']) {
  await user.click(await within(tree()).findByRole('button', { name: 'New' }))
  await user.click(screen.getByRole('menuitem', { name: 'Asset' }))
  return screen.findByRole('dialog', { name: 'New asset' })
}

describe('create asset', () => {
  it('creates an asset with only a name and opens its page on the Definition tab', async () => {
    const { user, api } = renderApp(project)
    const dialog = await openNewAssetDialog(user)

    expect(await within(dialog).findByLabelText('Item')).toHaveTextContent('Headlamp system')
    await user.type(within(dialog).getByLabelText(/Name/), '  Low beam relay  ')
    await user.click(within(dialog).getByRole('button', { name: 'Create & open' }))

    expect(await screen.findByRole('heading', { name: 'Low beam relay, Asset AS-5' })).toBeInTheDocument()
    expect(screen.queryByRole('dialog')).not.toBeInTheDocument()
    expect(screen.getByTestId('location')).toHaveTextContent(/^\/projects\/headlamp\/assets\/.+$/)
    expect(within(screen.getByRole('navigation', { name: 'Asset tabs' })).getByRole('link', { name: 'Definition' })).toHaveAttribute('aria-current', 'page')
    expect(within(tree()).getByRole('link', { name: 'AS-5 Low beam relay, Asset' })).toBeInTheDocument()
    const created = (await api.content.assets('headlamp', 'i-01')).at(-1)!
    expect(created).toMatchObject({ code: 'AS-5', name: 'Low beam relay', component: '', properties: [] })
    expect(await api.assets.get('headlamp', created.id)).toMatchObject({ description: null, identification_source: null, properties: [] })
  })

  it('shows the asset in the tree when creating one of its properties failed', async () => {
    const api = createMockItemApi()
    const addAsset = api.content.addAsset
    // As the real service: the asset is created, then creating a property fails.
    api.content.addAsset = async (projectId, itemId, asset) => {
      await addAsset(projectId, itemId, { ...asset, properties: [] })
      throw new Error('Server error')
    }
    const { user } = renderApp(project, api)
    const dialog = await openNewAssetDialog(user)

    await user.type(within(dialog).getByLabelText(/Name/), 'Low beam relay')
    await user.click(within(dialog).getByRole('checkbox', { name: 'Integrity' }))
    await user.click(within(dialog).getByRole('button', { name: 'Create & open' }))

    expect(await within(dialog).findByRole('alert')).toBeInTheDocument()
    await user.click(within(dialog).getByRole('button', { name: 'Cancel' }))
    await openTree()
    expect(await within(tree()).findByRole('link', { name: 'AS-5 Low beam relay, Asset' })).toBeInTheDocument()
  })

  it('creates the declared properties in C / I / A order', async () => {
    const { user, api } = renderApp(project)
    const dialog = await openNewAssetDialog(user)

    await user.type(within(dialog).getByLabelText(/Name/), 'Diagnostic log')
    await user.click(within(dialog).getByRole('checkbox', { name: 'Availability' }))
    await user.click(within(dialog).getByRole('checkbox', { name: 'Confidentiality' }))
    await user.click(within(dialog).getByRole('button', { name: 'Create & open' }))

    await screen.findByRole('heading', { name: 'Diagnostic log, Asset AS-5' })
    expect((await api.content.assets('headlamp', 'i-01')).at(-1)!.properties).toEqual(['C', 'A'])
    const properties = within(screen.getByRole('group', { name: 'Cybersecurity properties' }))
    expect(properties.getByRole('checkbox', { name: /Confidentiality/ })).toBeChecked()
    expect(properties.getByRole('checkbox', { name: /Integrity/ })).not.toBeChecked()
  })

  it('shows an example behind the title of each property without ticking it', async () => {
    const { user } = renderApp(project)
    const dialog = await openNewAssetDialog(user)
    const group = within(dialog).getByRole('group', { name: 'Cybersecurity properties' })

    await user.click(within(group).getByRole('button', { name: 'Example for Confidentiality' }))
    expect(await screen.findByText('The diagnostic session key must stay secret.')).toBeVisible()
    // The question mark is part of neither the name nor the hint, and a click on it leaves the card unticked.
    expect(within(group).getByRole('checkbox', { name: 'Confidentiality' })).toHaveAccessibleDescription('The asset is not disclosed to unauthorised persons, systems or processes.')
    expect(within(group).getByRole('checkbox', { name: 'Confidentiality' })).not.toBeChecked()
    await user.keyboard('{Escape}')
    await waitFor(() => expect(screen.queryByText('The diagnostic session key must stay secret.')).not.toBeInTheDocument())
    expect(dialog).toBeInTheDocument()

    await user.click(within(group).getByRole('button', { name: 'Example for Availability' }))
    expect(await screen.findByText('The camera images must be available whenever the driver assistance needs them.')).toBeVisible()
  })

  it('explains the properties and lets a keyboard user select a single one', async () => {
    const { user, api } = renderApp(project)
    const dialog = await openNewAssetDialog(user)

    const group = within(dialog).getByRole('group', { name: 'Cybersecurity properties' })
    expect(group).toHaveAccessibleDescription(/whose compromise could lead to a damage scenario.*later linked to them/)
    const confidentiality = within(group).getByRole('checkbox', { name: 'Confidentiality' })
    const integrity = within(group).getByRole('checkbox', { name: 'Integrity' })
    const availability = within(group).getByRole('checkbox', { name: 'Availability' })
    expect(confidentiality).toHaveAccessibleDescription('The asset is not disclosed to unauthorised persons, systems or processes.')
    expect(integrity).toHaveAccessibleDescription('The asset stays accurate and complete.')
    expect(availability).toHaveAccessibleDescription('Authorised persons and systems can access and use the asset on demand.')

    // Each card is a checkbox followed by its example in the tab order; Space ticks only the focused checkbox.
    await user.type(within(dialog).getByLabelText(/Name/), 'Diagnostic log')
    for (let presses = 0; presses < 5 && document.activeElement !== confidentiality; presses++) await user.tab()
    expect(confidentiality).toHaveFocus()
    await user.tab()
    expect(within(group).getByRole('button', { name: 'Example for Confidentiality' })).toHaveFocus()
    await user.tab()
    expect(integrity).toHaveFocus()
    await user.keyboard(' ')
    await user.tab()
    await user.tab()
    expect(availability).toHaveFocus()
    expect(confidentiality).not.toBeChecked()
    expect(availability).not.toBeChecked()

    // A click on the card title ticks it as well.
    await user.click(within(group).getByText('Availability'))
    expect(availability).toBeChecked()
    await user.click(within(dialog).getByRole('button', { name: 'Create & open' }))

    await screen.findByRole('heading', { name: 'Diagnostic log, Asset AS-5' })
    expect((await api.content.assets('headlamp', 'i-01')).at(-1)!.properties).toEqual(['I', 'A'])
  })

  it('requires a name', async () => {
    const { user, api } = renderApp(project)
    const dialog = await openNewAssetDialog(user)

    await user.type(within(dialog).getByLabelText(/Name/), '   ')
    await user.click(within(dialog).getByRole('button', { name: 'Create & open' }))

    expect(within(dialog).getByLabelText(/Name/)).toHaveAccessibleDescription('Name is required.')
    expect(await api.content.assets('headlamp', 'i-01')).toHaveLength(4)
  })

  it('explains the required owning item before sending a create request', async () => {
    const api = createMockItemApi()
    await api.items.delete('headlamp', 'i-01')
    const addAsset = vi.spyOn(api.content, 'addAsset')
    const { user } = renderApp(project, api)
    const dialog = within(await openNewAssetDialog(user))

    await user.type(dialog.getByLabelText('Name'), 'Diagnostic log')
    await user.click(dialog.getByRole('button', { name: 'Create & open' }))

    expect(await dialog.findByRole('alert')).toHaveTextContent('Create an item first.')
    expect(dialog.getByLabelText('Item')).toHaveAccessibleDescription('Create an item first.')
    expect(addAsset).not.toHaveBeenCalled()
  })

  it('starts with the item of the current page', async () => {
    const api = createMockItemApi()
    const second = await api.items.create('headlamp', { name: 'Charging unit', scope_type: 'COMPONENT' })
    const { user } = renderApp(`${project}/items/${second.id}`, api)

    const dialog = await openNewAssetDialog(user)

    expect(await within(dialog).findByLabelText('Item')).toHaveTextContent('Charging unit')
    expect(within(dialog).getByLabelText('Item')).toBeEnabled()
  })

  it('points out a similar existing asset and opens it instead', async () => {
    const { user } = renderApp(project)
    const dialog = await openNewAssetDialog(user)

    await user.type(within(dialog).getByLabelText(/Name/), 'Camera frames')
    await user.click(await within(dialog).findByRole('link', { name: 'AS-3 Camera image data' }))

    expect(await screen.findByRole('heading', { name: 'Camera image data, Asset AS-3' })).toBeInTheDocument()
    expect(screen.queryByRole('dialog')).not.toBeInTheDocument()
  })
})

describe('findSimilarAsset', () => {
  const assets = [
    { id: 'a', code: 'AS-1', name: 'Camera image data', component: '', properties: [], damageScenarios: 0, threatScenarios: 0, maxRisk: null },
  ]

  it.each([
    ['camera frames', 'AS-1'],
    ['IMAGE', 'AS-1'],
    ['Firmware', undefined],
    // Words shorter than four letters are ignored.
    ['the cam', undefined],
    ['', undefined],
  ])('finds %j → %s', (name, code) => {
    expect(findSimilarAsset(name, assets)?.code).toBe(code)
  })
})
