import { notifications } from '@/test/notifications'
import { act, screen, waitFor, within } from '@testing-library/react'
import { describe, expect, it, vi } from 'vitest'
import { ApiError } from '../../api/errors'
import { createMockItemApi } from '@/test/mocks/mockItemApi'
import { openBranches, openTree } from '../../test/openTree'
import { renderApp } from '../../test/renderApp'

const project = '/projects/headlamp'
const page = `${project}/damage-scenarios/ds-01/relations`
const TS01 = 'TS-1 Spoofed headlamp command on the CAN bus'
const A01 = 'AS-1 Headlamp on/off command'

const tree = () => screen.getByRole('navigation', { name: 'Project elements' })
const section = (name: string) => within(screen.getByRole('region', { name }))
const findSection = async (name: string) => within(await screen.findByRole('region', { name }))

async function add(user: ReturnType<typeof renderApp>['user'], sectionName: string, button: string, option: RegExp) {
  await user.click((await findSection(sectionName)).getByRole('button', { name: button }))
  await user.click(within(await screen.findByRole('dialog', { name: button })).getByRole('button', { name: option }))
}

async function remove(user: ReturnType<typeof renderApp>['user'], sectionName: string, name: string) {
  await user.click((await findSection(sectionName)).getByRole('button', { name: `Remove link to ${name}` }))
  await user.click(within(await screen.findByRole('alertdialog')).getByRole('button', { name: 'Remove link' }))
}

describe('damage scenario relations', () => {
  it('lists the linked assets with their properties and the threat scenarios', async () => {
    renderApp(page)

    const assets = await findSection('Assets')
    expect(assets.getByRole('link', { name: 'Headlamp on/off command' })).toHaveAttribute('href', `${project}/assets/a-01`)
    const properties = assets.getByRole('group', { name: 'AS-1 properties' })
    expect(within(properties).getAllByRole('button', { pressed: true }).map((button) => button.textContent)).toEqual(['I', 'A'])
    // The asset has no C, so it is shown as not available instead of being a toggle.
    expect(within(properties).queryByRole('button', { name: 'AS-1 Confidentiality' })).not.toBeInTheDocument()
    expect(within(properties).getByText('Confidentiality: not a property of this asset')).toBeInTheDocument()
    expect(section('Threat scenarios').getByRole('link', { name: 'Spoofed headlamp command on the CAN bus' })).toHaveAttribute(
      'href',
      `${project}/threat-scenarios/ts-01`,
    )
  })

  it('shows whether the linked elements are above or below in the hierarchy', async () => {
    renderApp(page)

    expect((await findSection('Assets')).getByTitle('Above in the hierarchy')).toHaveTextContent('Above in the hierarchy')
    expect(section('Threat scenarios').getByTitle('Below in the hierarchy')).toHaveTextContent('Below in the hierarchy')
  })

  it('adds further threat scenarios and shows them in the tree and tab count', async () => {
    const { user, api } = renderApp(page)

    await add(user, 'Threat scenarios', 'Add threat scenario', /TS-2 Replayed headlamp command/)

    expect(await section('Threat scenarios').findByRole('link', { name: 'Replayed headlamp command on the CAN bus' })).toBeInTheDocument()
    await openTree()
    expect(await within(tree()).findByRole('link', { name: /TS-2 Replayed headlamp command/ })).toBeInTheDocument()
    expect(await screen.findByRole('link', { name: 'Relations 3' })).toBeInTheDocument()
    expect((await api.damageScenarios.relations('headlamp', 'ds-01')).threatScenarios.map((t) => t.code)).toEqual(['TS-1', 'TS-2'])
  })

  it('offers only threat scenarios that are not linked yet', async () => {
    const { user } = renderApp(page)

    await user.click((await findSection('Threat scenarios')).getByRole('button', { name: 'Add threat scenario' }))

    const dialog = within(await screen.findByRole('dialog', { name: 'Add threat scenario' }))
    expect(dialog.queryByRole('button', { name: /TS-1/ })).not.toBeInTheDocument()
    expect(dialog.getByRole('button', { name: /TS-2/ })).toBeInTheDocument()
    expect(dialog.getByRole('button', { name: /TS-3/ })).toBeInTheDocument()
    expect(dialog.getByRole('button', { name: 'Create new threat scenario…' })).toBeEnabled()
  })

  it('links one threat scenario to several damage scenarios', async () => {
    const api = createMockItemApi()
    const second = await api.damageScenarios.create('headlamp', {
      item_definition_id: 'i-01',
      title: 'Glare for oncoming traffic',
      asset_properties: [{ asset_id: 'a-03', property: 'I' }],
    })
    const { user } = renderApp(`${project}/damage-scenarios/${second.id}/relations`, api)

    await add(user, 'Threat scenarios', 'Add threat scenario', /TS-1 Spoofed/)

    await waitFor(() => {
      openBranches()
      expect(within(tree()).getAllByRole('link', { name: new RegExp(TS01) })).toHaveLength(2)
    })
    // The attack paths of the threat scenario come along.
    expect(within(tree()).getAllByRole('link', { name: /AP-1/ })).toHaveLength(2)
  })

  it('removes a threat scenario link after confirmation and keeps the threat scenario available', async () => {
    const { user, api } = renderApp(page)

    await user.click((await findSection('Threat scenarios')).getByRole('button', { name: `Remove link to ${TS01}` }))
    await user.click(within(await screen.findByRole('alertdialog')).getByRole('button', { name: 'Cancel' }))
    expect(section('Threat scenarios').getByRole('link', { name: 'Spoofed headlamp command on the CAN bus' })).toBeInTheDocument()
    await waitFor(() => expect(section('Threat scenarios').getByRole('button', { name: `Remove link to ${TS01}` })).toHaveFocus())

    await remove(user, 'Threat scenarios', TS01)

    expect(await section('Threat scenarios').findByText('No threat scenarios linked yet.')).toBeInTheDocument()
    await waitFor(() => expect(section('Threat scenarios').getByRole('button', { name: 'Add threat scenario' })).toHaveFocus())
    expect(await screen.findByRole('link', { name: 'Relations 1' })).toBeInTheDocument()
    expect(await api.content.threatScenarios('headlamp', 'i-01')).toContainEqual(expect.objectContaining({ code: 'TS-1' }))
  })

  it('adds an asset with all its properties and offers only assets with properties', async () => {
    const api = createMockItemApi()
    await api.content.addAsset('headlamp', 'i-01', { name: 'Unrated asset', properties: [] })
    const { user } = renderApp(page, api)

    await user.click((await findSection('Assets')).getByRole('button', { name: 'Add asset' }))
    const dialog = within(await screen.findByRole('dialog', { name: 'Add asset' }))
    expect(dialog.queryByRole('button', { name: /Unrated asset/ })).not.toBeInTheDocument()
    await user.click(dialog.getByRole('button', { name: /AS-4 Diagnostic session key/ }))

    const properties = await section('Assets').findByRole('group', { name: 'AS-4 properties' })
    expect(within(properties).getAllByRole('button', { pressed: true }).map((button) => button.textContent)).toEqual(['C', 'I'])
    await waitFor(async () => expect((await api.content.assets('headlamp', 'i-01')).find((a) => a.id === 'a-04')).toMatchObject({ damageScenarios: 1, threatScenarios: 1 }))
  })

  it('shows the properties of each asset in the add dialog and links all of them', async () => {
    const { user, api } = renderApp(page)

    await user.click((await findSection('Assets')).getByRole('button', { name: 'Add asset' }))
    const dialog = within(await screen.findByRole('dialog', { name: 'Add asset' }))
    await user.click(dialog.getByRole('button', { name: 'AS-4 Diagnostic session key Properties C, I' }))

    await section('Assets').findByRole('group', { name: 'AS-4 properties' })
    expect((await api.damageScenarios.relations('headlamp', 'ds-01')).assets.find((a) => a.id === 'a-04')).toMatchObject({ linkedProperties: ['C', 'I'] })
  })

  it('filters the elements to link by name and ID and starts a new search on every opening', async () => {
    const { user } = renderApp(page)
    const openDialog = async () => {
      await user.click((await findSection('Threat scenarios')).getByRole('button', { name: 'Add threat scenario' }))
      return within(await screen.findByRole('dialog', { name: 'Add threat scenario' }))
    }
    const dialog = await openDialog()
    const search = dialog.getByRole('textbox', { name: 'Search by name, ID, or type a new name' })

    await user.type(search, 'denial')
    expect(dialog.queryByRole('button', { name: /TS-2/ })).not.toBeInTheDocument()
    expect(dialog.getByRole('button', { name: /TS-3/ })).toBeInTheDocument()
    await user.clear(search)
    await user.type(search, 'ts-2')
    expect(dialog.getByRole('button', { name: /TS-2/ })).toBeInTheDocument()
    expect(dialog.queryByRole('button', { name: /TS-3/ })).not.toBeInTheDocument()
    await user.type(search, 'x')
    expect(dialog.getByText('No threat scenarios match "ts-2x".')).toBeInTheDocument()

    await user.click(dialog.getByRole('button', { name: 'Close' }))
    expect((await openDialog()).getByRole('textbox', { name: 'Search by name, ID, or type a new name' })).toHaveValue('')
  })

  it('changes the properties of a link but keeps the last one', async () => {
    const { user, api } = renderApp(page)
    const assets = await findSection('Assets')

    await user.click(assets.getByRole('button', { name: 'AS-1 Availability' }))

    await waitFor(() => expect(assets.getByRole('button', { name: 'AS-1 Availability' })).toHaveAttribute('aria-pressed', 'false'))
    expect((await api.damageScenarios.relations('headlamp', 'ds-01')).assets[0].linkedProperties).toEqual(['I'])
    const integrity = assets.getByRole('button', { name: 'AS-1 Integrity' })
    await waitFor(() => expect(integrity).toHaveAttribute('aria-disabled', 'true'))
    await user.click(integrity)
    expect(integrity).toHaveAttribute('aria-pressed', 'true')
    expect((await api.damageScenarios.relations('headlamp', 'ds-01')).assets[0].linkedProperties).toEqual(['I'])
  })

  it('removes the last asset link, keeps the page open and moves the damage scenario to "Unassigned"', async () => {
    const { user, api } = renderApp(page)

    await remove(user, 'Assets', A01)

    expect(await section('Assets').findByText('No assets linked yet.')).toBeInTheDocument()
    expect(screen.getByRole('heading', { name: 'Headlamp turns off while driving at night, Damage scenario DS-1' })).toBeInTheDocument()
    const unassigned = within(await within(tree()).findByRole('list', { name: 'Damage scenarios in IT-1 Headlamp system' }))
    expect(unassigned.getByRole('link', { name: /DS-1/ })).toHaveAttribute('aria-current', 'page')
    openBranches()
    expect(unassigned.getByRole('link', { name: /TS-1/ })).toBeInTheDocument()
    expect(within(tree()).getAllByRole('link', { name: /DS-1/ })).toHaveLength(1)
    expect(await api.damageScenarios.get('headlamp', 'ds-01')).toMatchObject({ code: 'DS-1' })
  })

  it('shows an error and keeps the links when saving fails', async () => {
    const api = createMockItemApi()
    api.damageScenarios.linkThreatScenario = () => Promise.reject(new ApiError(500, 'Server error'))
    const { user } = renderApp(page, api)

    await add(user, 'Threat scenarios', 'Add threat scenario', /TS-3/)

    expect(await notifications().findByText(/The link could not be changed/)).toBeVisible()
    expect(section('Threat scenarios').getAllByRole('listitem')).toHaveLength(1)
  })

  it('keeps the focus on the remove button when removing fails', async () => {
    const api = createMockItemApi()
    api.damageScenarios.unlinkThreatScenario = () => Promise.reject(new ApiError(500, 'Server error'))
    const { user } = renderApp(page, api)

    await remove(user, 'Threat scenarios', TS01)

    expect(await notifications().findByText(/The link could not be changed/)).toBeVisible()
    await waitFor(() => expect(section('Threat scenarios').getByRole('button', { name: `Remove link to ${TS01}` })).toHaveFocus())
  })

  it('shows an error when the relations cannot be loaded', async () => {
    const api = createMockItemApi()
    api.damageScenarios.relations = () => Promise.reject(new ApiError(500, 'Server error'))
    renderApp(page, api)

    expect(await screen.findByText('The relations could not be loaded.')).toBeInTheDocument()
  })

  it('shows a loading state until the relations arrive', async () => {
    const api = createMockItemApi()
    api.damageScenarios.relations = () => new Promise(() => undefined)
    renderApp(page, api)

    expect(await screen.findByText('Loading relations…')).toBeInTheDocument()
  })

  it('keeps the links and shows an error when refreshing them fails', async () => {
    const api = createMockItemApi()
    const { user } = renderApp(page, api)
    await findSection('Threat scenarios')
    api.damageScenarios.relations = () => Promise.reject(new ApiError(500, 'Server error'))

    await add(user, 'Threat scenarios', 'Add threat scenario', /TS-3/)

    expect(await screen.findByText('The relations could not be refreshed.')).toBeInTheDocument()
    expect(section('Threat scenarios').getByRole('link', { name: 'Spoofed headlamp command on the CAN bus' })).toBeInTheDocument()
    // The saved link is shown although the refetch failed, and it is not offered again.
    expect(section('Threat scenarios').getByRole('link', { name: 'Denial of service on the body control ECU' })).toBeInTheDocument()
    await user.click(section('Threat scenarios').getByRole('button', { name: 'Add threat scenario' }))
    expect(within(await screen.findByRole('dialog', { name: 'Add threat scenario' })).queryByRole('button', { name: /TS-3/ })).not.toBeInTheDocument()
  })

  it('shows an error in the add dialog when the elements to link cannot be loaded', async () => {
    const api = createMockItemApi()
    api.content.assets = () => Promise.reject(new ApiError(500, 'Server error'))
    api.content.threatScenarios = () => Promise.reject(new ApiError(500, 'Server error'))
    const { user } = renderApp(page, api)

    await user.click((await findSection('Assets')).getByRole('button', { name: 'Add asset' }))
    const assets = within(await screen.findByRole('dialog', { name: 'Add asset' }))
    expect(await assets.findByRole('alert')).toHaveTextContent('The assets of this item could not be loaded.')
    expect(assets.queryByText('No assets left to link.')).not.toBeInTheDocument()
    await user.click(assets.getByRole('button', { name: 'Close' }))

    await user.click(section('Threat scenarios').getByRole('button', { name: 'Add threat scenario' }))
    const threats = within(await screen.findByRole('dialog', { name: 'Add threat scenario' }))
    expect(await threats.findByRole('alert')).toHaveTextContent('The threat scenarios of this item could not be loaded.')
  })

  it('shows a loading state in the add dialog until the elements to link arrive', async () => {
    const api = createMockItemApi()
    api.content.threatScenarios = () => new Promise(() => undefined)
    const { user } = renderApp(page, api)

    await user.click((await findSection('Threat scenarios')).getByRole('button', { name: 'Add threat scenario' }))

    const dialog = within(await screen.findByRole('dialog', { name: 'Add threat scenario' }))
    expect(dialog.getByText('Loading…')).toBeInTheDocument()
    expect(dialog.queryByText('No threat scenarios left to link.')).not.toBeInTheDocument()
  })

  it('keeps the focus and ignores further changes while saving', async () => {
    const api = createMockItemApi()
    const { linkAsset } = api.damageScenarios
    const saved = vi.fn<() => void>()
    let finish!: () => void
    api.damageScenarios.linkAsset = (...args) => {
      saved()
      return new Promise((resolve) => {
        finish = () => resolve(linkAsset(...args))
      })
    }
    const { user } = renderApp(page, api)
    const assets = await findSection('Assets')
    const availability = assets.getByRole('button', { name: 'AS-1 Availability' })

    await user.click(availability)
    await waitFor(() => expect(availability).toHaveAttribute('aria-disabled', 'true'))

    expect(availability).toHaveFocus()
    await user.click(assets.getByRole('button', { name: 'AS-1 Integrity' }))
    await user.click(assets.getByRole('button', { name: 'Add asset' }))
    expect(saved).toHaveBeenCalledTimes(1)
    expect(screen.queryByRole('dialog')).not.toBeInTheDocument()

    act(() => finish())
    await waitFor(() => expect(availability).toHaveAttribute('aria-pressed', 'false'))
  })

  it('unlocks the changes once saved, without waiting for the refetch', async () => {
    const api = createMockItemApi()
    const { user } = renderApp(page, api)
    const assets = await findSection('Assets')
    api.damageScenarios.relations = () => new Promise(() => undefined)
    const availability = assets.getByRole('button', { name: 'AS-1 Availability' })

    await user.click(availability)

    await waitFor(() => expect(availability).toHaveAttribute('aria-pressed', 'false'))
    expect(availability).not.toHaveAttribute('aria-disabled', 'true')
  })

  it('blocks the other section while a link is saving, so an older response cannot overwrite a newer one', async () => {
    const api = createMockItemApi()
    const { linkAsset } = api.damageScenarios
    let finish!: () => void
    api.damageScenarios.linkAsset = (...args) =>
      new Promise((resolve) => {
        finish = () => resolve(linkAsset(...args))
      })
    const { user } = renderApp(page, api)
    const assets = await findSection('Assets')
    const availability = assets.getByRole('button', { name: 'AS-1 Availability' })

    await user.click(availability)
    await waitFor(() => expect(availability).toHaveAttribute('aria-disabled', 'true'))

    const threats = section('Threat scenarios')
    expect(threats.getByRole('button', { name: `Remove link to ${TS01}` })).toHaveAttribute('aria-disabled', 'true')
    await user.click(threats.getByRole('button', { name: 'Add threat scenario' }))
    expect(screen.queryByRole('dialog')).not.toBeInTheDocument()

    act(() => finish())
    await waitFor(() => expect(threats.getByRole('button', { name: `Remove link to ${TS01}` })).not.toHaveAttribute('aria-disabled', 'true'))
  })
})
