import { notifications } from '@/test/notifications'
import { act, screen, waitFor, within } from '@testing-library/react'
import { describe, expect, it } from 'vitest'
import { ApiError, CreatedWithoutLinksError } from '../../api/errors'
import { createMockItemApi } from '@/test/mocks/mockItemApi'
import { holdRequest } from '../../test/holdRequest'
import { renderApp } from '../../test/renderApp'

const project = '/projects/headlamp'
const page = `${project}/assets/a-01`
const location = () => screen.getByTestId('location')

const tree = () => screen.getByRole('navigation', { name: 'Project elements' })
const section = (name: string) => within(screen.getByRole('region', { name }))
const findSection = async (name: string) => within(await screen.findByRole('region', { name }))
const fail = () => Promise.reject(new ApiError(500, 'Server error'))
const conflict = 'This record has changed. Reload the page and review the latest version before trying again.'

/** The mock assets have no version; the backend's raise theirs with every change. */
function withVersion(api: ReturnType<typeof createMockItemApi>, version: number) {
  const get = api.assets.get
  api.assets.get = async (projectId, assetId) => ({ ...await get(projectId, assetId), version })
  return api
}

/** A second damage scenario of the item, linked to AS-3 only, so AS-1 can link it. */
async function apiWithSecondScenario() {
  const api = createMockItemApi()
  const second = await api.damageScenarios.create('headlamp', {
    item_definition_id: 'i-01',
    title: 'Glare for oncoming traffic',
    asset_properties: [{ asset_id: 'a-03', property: 'I' }],
  })
  return { api, second }
}

describe('asset page', () => {
  it('links a new damage scenario to the opened asset even when the item asset list is stale', async () => {
    const api = createMockItemApi()
    const asset = await api.content.addAsset('headlamp', 'i-01', { name: 'Light sensor', properties: [] })
    const listAssets = api.content.assets
    api.content.assets = async (...args) => (await listAssets(...args)).filter(({ id }) => id !== asset.id)
    const { user } = renderApp(`${project}/assets/${asset.id}`, api)

    const next = await screen.findByRole('button', { name: 'Next: Relations' })
    expect(next).toBeDisabled()
    expect(next).toHaveAccessibleDescription('Select and save a cybersecurity property to add a damage scenario.')
    await user.click(screen.getByRole('checkbox', { name: /Integrity/ }))
    expect(screen.queryByRole('link', { name: 'Next: Relations' })).not.toBeInTheDocument()
    await user.click(screen.getByRole('button', { name: 'Save' }))
    await user.click(await screen.findByRole('link', { name: 'Next: Relations' }))

    const damage = await findSection('Damage scenarios')
    await user.click(damage.getByRole('button', { name: 'Add damage scenario' }))
    const picker = within(await screen.findByRole('dialog', { name: 'Add damage scenario' }))
    await user.type(picker.getByRole('textbox'), 'Light sensor stops responding')
    await user.click(picker.getByRole('button', { name: /Create "Light sensor stops responding"/ }))

    const create = within(await screen.findByRole('dialog', { name: 'New damage scenario' }))
    expect(create.getByLabelText('Item')).toBeDisabled()
    expect(await create.findByRole('button', { name: `${asset.code} Integrity` })).toHaveAttribute('aria-pressed', 'true')
    await user.click(create.getByRole('button', { name: 'Create & open' }))

    expect(await screen.findByRole('heading', { name: /Light sensor stops responding, Damage scenario/ })).toBeVisible()
    expect(await screen.findByRole('link', { name: 'Next: Impact' })).toHaveAttribute('href', expect.stringContaining('?itemId=i-01'))
    await user.click(within(tree()).getByRole('link', { name: `${asset.code} Light sensor` }))
    expect(await screen.findByRole('link', { name: 'Next: Risks' })).toBeVisible()
    expect((await api.assets.relations('headlamp', asset.id)).damageScenarios).toEqual([
      expect.objectContaining({ name: 'Light sensor stops responding', linkedProperties: ['I'] }),
    ])
  })

  it('offers the declared property for a new damage scenario when the item asset list could not be refreshed', async () => {
    const api = createMockItemApi()
    const asset = await api.content.addAsset('headlamp', 'i-01', { name: 'Light sensor', properties: [] })
    const { user } = renderApp(`${project}/items/i-01/assets`, api)
    // The list is cached without the property, and refreshing it after the save fails.
    await user.click(await within(screen.getByRole('main')).findByRole('link', { name: 'Light sensor' }))
    api.content.assets = fail
    await user.click(await screen.findByRole('checkbox', { name: /Integrity/ }))
    await user.click(screen.getByRole('button', { name: 'Save' }))
    await user.click(await screen.findByRole('link', { name: 'Next: Relations' }))

    await user.click((await findSection('Damage scenarios')).getByRole('button', { name: 'Add damage scenario' }))
    await user.type(await screen.findByRole('textbox', { name: 'Search by name, ID, or type a new name' }), 'Sensor fails')
    await user.click(screen.getByRole('button', { name: /Create "Sensor fails"/ }))
    const create = within(await screen.findByRole('dialog', { name: 'New damage scenario' }))
    expect(create.getByRole('button', { name: `${asset.code} Integrity` })).toHaveAttribute('aria-pressed', 'true')
    await user.click(create.getByRole('button', { name: 'Create & open' }))

    expect(await screen.findByRole('heading', { name: /Sensor fails, Damage scenario/ })).toBeVisible()
    expect((await api.assets.relations('headlamp', asset.id)).damageScenarios).toEqual([
      expect.objectContaining({ name: 'Sensor fails', linkedProperties: ['I'] }),
    ])
  })

  it('shows the tabs of the wireframe with Definition as default and the number of relations', async () => {
    renderApp(page)

    expect(await screen.findByRole('heading', { name: 'Headlamp on/off command, Asset AS-1' })).toBeInTheDocument()
    const tabs = within(screen.getByRole('navigation', { name: 'Asset tabs' }))
    expect(tabs.getByRole('link', { name: 'Definition' })).toHaveAttribute('aria-current', 'page')
    expect(tabs.getByRole('link', { name: 'Risks' })).toHaveAttribute('href', `${page}/risks`)
    // DS-1 and TS-1, which reaches the asset through DS-1.
    expect(await tabs.findByRole('link', { name: 'Relations 2' })).toHaveAttribute('href', `${page}/relations`)
  })

  it('shows direct and indirect scenario links beside the properties for viewers', async () => {
    const api = createMockItemApi()
    await api.threatScenarios.linkDamageScenario('headlamp', 'ts-02', 'ds-01')
    const get = api.projects.get
    api.projects.get = async (...args) => ({ ...await get(...args), role: 'VIEWER' })
    const { user } = renderApp(page, api)

    const summary = await findSection('Linked scenarios')
    const damage = within(summary.getByRole('list', { name: 'Damage scenarios' }))
    const direct = within(summary.getByRole('list', { name: 'Threat scenarios targeting it' }))
    const indirect = within(summary.getByRole('list', { name: 'Threat scenarios affecting it via damage' }))
    expect(damage.getByRole('link', { name: /DS-1 Headlamp turns off/ })).toHaveAttribute('href', `${project}/damage-scenarios/ds-01/impact`)
    expect(direct.getByRole('link', { name: /TS-1 Spoofed headlamp/ })).toHaveAttribute('href', `${project}/threat-scenarios/ts-01`)
    expect(indirect.getByRole('link', { name: /TS-2 Replayed headlamp/ })).toHaveAttribute('href', `${project}/threat-scenarios/ts-02`)
    expect(summary.queryByRole('button')).not.toBeInTheDocument()
    await user.click(summary.getByRole('link', { name: 'View all scenario links' }))
    expect(location()).toHaveTextContent(`${page}/relations`)
  })

  it('shows a not-found state for unknown assets', async () => {
    renderApp(`${project}/assets/nope`)

    expect(await screen.findByRole('heading', { name: 'Asset not found' })).toBeInTheDocument()
  })

  it('shows an error when the asset cannot be loaded', async () => {
    const api = createMockItemApi()
    api.assets.get = fail
    renderApp(page, api)

    expect(await screen.findByText('The asset could not be loaded.')).toBeInTheDocument()
  })
})

describe('delete asset', () => {
  it('names the asset and what is deleted with it, and keeps it on cancel', async () => {
    const { user, api } = renderApp(page)

    await user.click(await screen.findByRole('button', { name: 'Delete asset' }))
    const dialog = screen.getByRole('alertdialog', { name: 'Delete "Headlamp on/off command"?' })
    expect(dialog).toHaveTextContent('links to damage and threat scenarios are deleted with it; the scenarios themselves remain.')
    await user.click(within(dialog).getByRole('button', { name: 'Cancel' }))

    expect(screen.queryByRole('alertdialog')).not.toBeInTheDocument()
    expect((await api.assets.get('headlamp', 'a-01')).name).toBe('Headlamp on/off command')
  })

  it('deletes the asset, removes it from the tree and returns to its item', async () => {
    const { user, api } = renderApp(page)

    await user.click(await screen.findByRole('button', { name: 'Delete asset' }))
    await user.click(within(screen.getByRole('alertdialog')).getByRole('button', { name: 'Delete asset' }))

    await waitFor(() => expect(screen.getByTestId('location')).toHaveTextContent(new RegExp(`^${project}/items/i-01$`)))
    await waitFor(() => expect(within(tree()).queryByRole('link', { name: /Headlamp on\/off command/ })).not.toBeInTheDocument())
    await expect(api.assets.get('headlamp', 'a-01')).rejects.toMatchObject({ status: 404 })
  })

  it('keeps the dialog open and shows an error when deleting fails', async () => {
    const api = createMockItemApi()
    api.assets.delete = fail
    const { user } = renderApp(page, api)

    await user.click(await screen.findByRole('button', { name: 'Delete asset' }))
    const dialog = screen.getByRole('alertdialog')
    await user.click(within(dialog).getByRole('button', { name: 'Delete asset' }))

    expect(await within(dialog).findByRole('alert')).toHaveTextContent('The asset could not be deleted.')
  })

  it('deletes the version that was shown and reports when the asset changed meanwhile', async () => {
    const api = withVersion(createMockItemApi(), 7)
    let deleted: number | undefined
    api.assets.delete = async (_projectId, _assetId, version) => {
      deleted = version
      throw new ApiError(412, 'Precondition Failed')
    }
    const { user } = renderApp(page, api)

    await user.click(await screen.findByRole('button', { name: 'Delete asset' }))
    const dialog = screen.getByRole('alertdialog')
    await user.click(within(dialog).getByRole('button', { name: 'Delete asset' }))

    expect(await within(dialog).findByRole('alert')).toHaveTextContent(conflict)
    expect(deleted).toBe(7)
  })
})

/** An asset of a project from the backend: assets are connected there, the damage and threat scenarios not yet (#251). */
async function renderRealAsset(path = '') {
  const api = createMockItemApi()
  const item = await api.items.create('battery-security', { name: 'Battery ECU', scope_type: 'ITEM' })
  const asset = await api.content.addAsset('battery-security', item.id, { name: 'Cell voltages', properties: ['I'] })
  return renderApp(`/projects/battery-security/assets/${asset.id}${path}`, api)
}

describe('asset of a project from the backend', () => {
  it('says nothing about the use of a property that leads to no damage scenario yet', async () => {
    await renderRealAsset()

    const integrity = await screen.findByRole('checkbox', { name: /Integrity/ })
    expect(integrity).toBeChecked()
    await waitFor(() => expect(integrity).toHaveAccessibleDescription('The asset stays accurate and complete.'))
    expect(screen.queryByText(/^Leads to/)).not.toBeInTheDocument()
  })

  it('shows Relations with their number and the Risks tab instead of placeholders', async () => {
    const { user } = await renderRealAsset('/relations')

    expect(await screen.findByRole('link', { name: 'Relations 0' })).toBeInTheDocument()
    expect(screen.queryByText('Relations: not implemented yet')).not.toBeInTheDocument()
    await user.click(screen.getByRole('link', { name: 'Risks' }))
    expect(await screen.findByRole('link', { name: 'Link a damage scenario on the Relations tab.' })).toBeInTheDocument()
    expect(screen.queryByText('Risks: not implemented yet')).not.toBeInTheDocument()
  })
})

describe('asset definition', () => {
  it('shows the fields of the data model and the declared properties with their use', async () => {
    renderApp(page)

    expect(await screen.findByLabelText(/Name/)).toHaveDisplayValue('Headlamp on/off command')
    expect(screen.getByLabelText('Identification source')).toHaveDisplayValue('Item definition')
    expect(screen.getByLabelText('Description')).toHaveDisplayValue('CAN message from the body control ECU that switches the low beam on and off.')

    const properties = within(screen.getByRole('group', { name: 'Cybersecurity properties' }))
    expect(screen.getByRole('group', { name: 'Cybersecurity properties' })).toHaveAccessibleDescription(/whose compromise could lead to a damage scenario/)
    expect(properties.getByRole('checkbox', { name: /Confidentiality/ })).not.toBeChecked()
    expect(properties.getByRole('checkbox', { name: /Confidentiality/ })).toHaveAccessibleDescription('The asset is not disclosed to unauthorised persons, systems or processes.')
    expect(properties.getByRole('checkbox', { name: /Integrity/ })).toBeChecked()
    expect(properties.getByRole('checkbox', { name: /Integrity/ })).toHaveAccessibleDescription(/complete\. Leads to DS-1 · targeted by TS-1/)
    expect(properties.getByRole('checkbox', { name: /Availability/ })).toHaveAccessibleDescription(/Leads to DS-1\./)
    expect(properties.getByLabelText('Integrity description')).toHaveDisplayValue('A forged command switches the headlamp off.')
    expect(properties.queryByLabelText('Confidentiality description')).not.toBeInTheDocument()
  })

  it('edits and saves the fields and properties and renames the asset in the tree', async () => {
    const { user, api } = renderApp(page)
    const name = await screen.findByLabelText(/Name/)
    expect(screen.getByRole('button', { name: 'Saved' })).toBeDisabled()

    await user.clear(name)
    await user.type(name, 'Low beam command')
    await user.selectOptions(screen.getByLabelText('Identification source'), 'Catalogue')
    await user.click(screen.getByRole('checkbox', { name: /Confidentiality/ }))
    await user.type(screen.getByLabelText('Confidentiality description'), 'Reveals when the driver is on the road.')
    await user.click(screen.getByRole('button', { name: 'Save' }))

    expect((await notifications().findAllByText(/^Asset .+ saved$/)).at(-1)).toBeInTheDocument()
    expect(screen.getByRole('button', { name: 'Saved' })).toBeDisabled()
    expect(await within(tree()).findByRole('link', { name: /AS-1 Low beam command/ })).toBeInTheDocument()
    expect(await api.assets.get('headlamp', 'a-01')).toMatchObject({
      name: 'Low beam command',
      identification_source: 'CATALOGUE',
      properties: [
        { property: 'C', description: 'Reveals when the driver is on the road.' },
        { property: 'I', description: 'A forged command switches the headlamp off.' },
        { property: 'A', description: 'A suppressed command leaves the headlamp off.' },
      ],
    })
    // The asset table of the item shows the new property too.
    expect((await api.content.assets('headlamp', 'i-01'))[0].properties).toEqual(['C', 'I', 'A'])
  })

  it('empties the identification source again with the empty choice', async () => {
    const { user, api } = renderApp(page)
    const source = await screen.findByLabelText('Identification source')
    expect(source).toHaveDisplayValue('Item definition')

    // The source is optional in the data model, so a wrong pick can be undone.
    await user.selectOptions(source, 'Select…')
    await user.click(screen.getByRole('button', { name: 'Save' }))

    expect((await notifications().findAllByText(/^Asset .+ saved$/)).at(-1)).toBeInTheDocument()
    expect(source).toHaveDisplayValue('Select…')
    expect(await api.assets.get('headlamp', 'a-01')).toMatchObject({ identification_source: null })
  })

  it('requires a name', async () => {
    const { user } = renderApp(page)

    await user.clear(await screen.findByLabelText(/Name/))
    await user.click(screen.getByRole('button', { name: 'Save' }))

    expect(screen.getByRole('alert')).toHaveTextContent('Name is required.')
    expect(screen.getByLabelText(/Name/)).toHaveAttribute('aria-invalid', 'true')
  })

  it('removes an unused property', async () => {
    const { user, api } = renderApp(`${project}/assets/a-02`)

    await user.click(await screen.findByRole('checkbox', { name: /Integrity/ }))
    await user.click(screen.getByRole('button', { name: 'Save' }))

    expect((await notifications().findAllByText(/^Asset .+ saved$/)).at(-1)).toBeInTheDocument()
    expect((await api.assets.get('headlamp', 'a-02')).properties).toEqual([])
  })

  it('keeps a property that leads to a damage scenario', async () => {
    const { user } = renderApp(page)
    const integrity = await screen.findByRole('checkbox', { name: /Integrity/ })

    // Only a lock shows it; screen readers get the reason as the description.
    expect(integrity).toHaveAccessibleDescription(/Leads to DS-1/)

    await user.click(integrity)

    expect(integrity).toBeChecked()
    expect(integrity).toHaveAttribute('aria-disabled', 'true')
    expect(screen.getByRole('button', { name: 'Saved' })).toBeDisabled()
  })

  it('explains a locked property when it is clicked and leads to the Relations tab', async () => {
    const { user } = renderApp(page)

    // Trying to deselect it opens the explanation, as does the lock itself.
    await user.click(await screen.findByRole('checkbox', { name: /Integrity/ }))
    expect(await screen.findByText('Linked to damage scenarios')).toBeVisible()
    expect(screen.getByText(/^Leads to DS-1/, { selector: '[data-slot="popover-content"] p' })).toBeVisible()
    await user.click(screen.getByRole('link', { name: 'Open Relations' }))

    expect(location()).toHaveTextContent(`${page}/relations`)
  })

  it('opens the same explanation from the lock', async () => {
    const { user } = renderApp(page)

    await user.click(await screen.findByRole('button', { name: 'Why Integrity is locked' }))
    expect(await screen.findByText('Linked to damage scenarios')).toBeVisible()
    expect(screen.getByRole('checkbox', { name: /Integrity/ })).toBeChecked()
  })

  it('shows an error when saving fails', async () => {
    const api = createMockItemApi()
    api.assets.update = fail
    const { user } = renderApp(page, api)

    await user.type(await screen.findByLabelText('Description'), '!')
    await user.click(screen.getByRole('button', { name: 'Save' }))

    expect(await screen.findByRole('alert')).toHaveTextContent('The asset could not be saved. Please try again.')
  })

  it('saves against the version that was shown and reports when the asset changed meanwhile', async () => {
    const api = withVersion(createMockItemApi(), 7)
    let seen: number | undefined
    api.assets.update = async (_projectId, _assetId, _body, shown) => {
      seen = shown?.version
      throw new ApiError(412, 'Precondition Failed')
    }
    const { user } = renderApp(page, api)

    await user.type(await screen.findByLabelText('Description'), '!')
    await user.click(screen.getByRole('button', { name: 'Save' }))

    expect(await screen.findByRole('alert')).toHaveTextContent(conflict)
    expect(seen).toBe(7)
  })

  it('shows what was saved before a later request of the save failed', async () => {
    const api = createMockItemApi()
    const update = api.assets.update
    // As the real service: the name is saved, then adding a property fails.
    api.assets.update = async (projectId, assetId, { name }) => {
      await update(projectId, assetId, { name })
      throw new ApiError(500, 'Server error')
    }
    const { user } = renderApp(page, api)

    const name = await screen.findByLabelText(/Name/)
    await user.clear(name)
    await user.type(name, 'Low beam command')
    await user.click(screen.getByRole('button', { name: 'Save' }))

    expect(await screen.findByRole('alert')).toHaveTextContent('The asset could not be saved. Please try again.')
    expect(await within(tree()).findByRole('link', { name: /AS-1 Low beam command/ })).toBeInTheDocument()
  })
})

describe('asset risks', () => {
  it('shows each damage × threat scenario of the asset with the calculated risk', async () => {
    renderApp(`${page}/risks`)

    const table = await screen.findByRole('table')
    const [, row] = within(table).getAllByRole('row')
    expect(within(row).getByLabelText('Properties I, A')).toBeInTheDocument()
    expect(within(row).getByRole('link', { name: /DS-1 Headlamp turns off/ })).toHaveAttribute('href', `${project}/damage-scenarios/ds-01/impact`)
    expect(within(row).getByRole('link', { name: /TS-1 Spoofed headlamp command/ })).toHaveAttribute('href', `${project}/threat-scenarios/ts-01/risks`)
    expect(within(row).getByText('targeted')).toBeInTheDocument()
    // AP-2 (Medium) is the most feasible path; Severe safety impact × Medium → 4, as on the threat scenario's Risks tab.
    expect(await within(row).findByText('Medium')).toBeInTheDocument()
    expect(within(row).getByText('via AP-2')).toBeInTheDocument()
    expect(within(row).getByText('Risk 4')).toBeInTheDocument()
    expect(screen.getByText('Highest risk 4')).toBeInTheDocument()
  })

  it('shows the risk as loading, not as not rated, while the risks of the threat scenario are pending', async () => {
    const api = createMockItemApi()
    const risks = holdRequest(api.threatScenarios.risks)
    api.threatScenarios.risks = risks.held
    renderApp(`${page}/risks`, api)

    const [, row] = within(await screen.findByRole('table')).getAllByRole('row')
    expect(within(row).getAllByText('Loading…')).toHaveLength(2)
    expect(within(row).queryByText('Not rated')).not.toBeInTheDocument()
    await act(() => risks.release())

    expect(await within(row).findByText('Risk 4')).toBeInTheDocument()
    expect(within(row).queryByText('Loading…')).not.toBeInTheDocument()
  })

  it('lists damage scenarios without a threat scenario as open', async () => {
    const { api, second } = await apiWithSecondScenario()
    renderApp(`${project}/assets/a-03/risks`, api)

    const row = (await screen.findAllByRole('row'))[1]
    expect(within(row).getByRole('link', { name: new RegExp(`${second.code} Glare`) })).toBeInTheDocument()
    expect(within(row).getByText('No threat scenario linked')).toBeInTheDocument()
    expect(within(row).getByText('N/A')).toBeInTheDocument()
  })

  it('explains that an asset without damage scenarios has no risks yet', async () => {
    renderApp(`${project}/assets/a-02/risks`)

    expect(await screen.findByText(/No risks yet/)).toBeInTheDocument()
    expect(screen.getByRole('link', { name: 'Link a damage scenario on the Relations tab.' })).toHaveAttribute('href', `${project}/assets/a-02/relations`)
  })

  it('shows an error when the risks cannot be loaded', async () => {
    const api = createMockItemApi()
    api.assets.relations = fail
    renderApp(`${page}/risks`, api)

    expect(await screen.findByRole('alert')).toHaveTextContent('The risks could not be loaded.')
  })
})

describe('asset relations', () => {
  it('lists the damage scenarios with their properties and the threat scenarios that reach the asset', async () => {
    renderApp(`${page}/relations`)

    const damage = await findSection('Damage scenarios')
    expect(damage.getByRole('link', { name: 'Headlamp turns off while driving at night' })).toHaveAttribute('href', `${project}/damage-scenarios/ds-01`)
    const properties = damage.getByRole('group', { name: 'DS-1 properties' })
    expect(within(properties).getAllByRole('button', { pressed: true }).map((button) => button.textContent)).toEqual(['I', 'A'])
    const targeting = section('Threat scenarios targeting it')
    expect(targeting.getByRole('link', { name: 'Spoofed headlamp command on the CAN bus' })).toHaveAttribute('href', `${project}/threat-scenarios/ts-01`)
    expect(targeting.getByLabelText('Properties I')).toBeInTheDocument()
    // Targets are chosen on the threat scenario, so these sections cannot change links.
    expect(targeting.queryByRole('button')).not.toBeInTheDocument()
    expect(section('Threat scenarios affecting it via damage').getByText('No other threat scenario leads to a damage scenario of this asset.')).toBeInTheDocument()
  })

  it('lists threat scenarios that lead to its damage without targeting it as derived', async () => {
    const api = createMockItemApi()
    await api.threatScenarios.linkDamageScenario('headlamp', 'ts-02', 'ds-01')
    renderApp(`${page}/relations`, api)

    const viaDamage = await findSection('Threat scenarios affecting it via damage')
    expect(viaDamage.getByRole('link', { name: 'Replayed headlamp command on the CAN bus' })).toBeInTheDocument()
    expect(viaDamage.getByText('via DS-1')).toBeInTheDocument()
  })

  it('links a damage scenario with all properties of the asset and refines them', async () => {
    const { api, second } = await apiWithSecondScenario()
    const { user } = renderApp(`${page}/relations`, api)

    await user.click((await findSection('Damage scenarios')).getByRole('button', { name: 'Add damage scenario' }))
    await user.click(within(await screen.findByRole('dialog', { name: 'Add damage scenario' })).getByRole('button', { name: /Glare for oncoming traffic/ }))

    const properties = await section('Damage scenarios').findByRole('group', { name: `${second.code} properties` })
    expect(within(properties).getAllByRole('button', { pressed: true }).map((button) => button.textContent)).toEqual(['I', 'A'])
    await user.click(within(properties).getByRole('button', { name: `${second.code} Availability` }))

    await waitFor(async () => expect((await api.assets.relations('headlamp', 'a-01')).damageScenarios.at(-1)?.linkedProperties).toEqual(['I']))
    expect(await screen.findByRole('link', { name: 'Relations 3' })).toBeInTheDocument()
  })

  it('removes a damage scenario link and the threat scenarios that reached the asset through it', async () => {
    const { user, api } = renderApp(page)

    const summary = await findSection('Linked scenarios')
    expect(summary.getByRole('link', { name: /DS-1 Headlamp turns off/ })).toBeVisible()
    await user.click(summary.getByRole('link', { name: 'View all scenario links' }))
    await user.click((await findSection('Damage scenarios')).getByRole('button', { name: 'Remove link to DS-1 Headlamp turns off while driving at night' }))
    await user.click(within(await screen.findByRole('alertdialog')).getByRole('button', { name: 'Remove link' }))

    expect(await section('Damage scenarios').findByText('No damage scenarios linked yet.')).toBeInTheDocument()
    expect(section('Threat scenarios targeting it').getByText('No threat scenario targets this asset yet.')).toBeInTheDocument()
    expect(await api.assets.relations('headlamp', 'a-01')).toEqual({ damageScenarios: [], threatScenarios: [] })
    await user.click(screen.getByRole('link', { name: 'Definition' }))
    expect((await findSection('Linked scenarios')).getByText(/No damage or threat scenarios are linked/)).toBeVisible()
  })

  it('asks for a property before a damage scenario can be linked', async () => {
    const api = createMockItemApi()
    await api.assets.update('headlamp', 'a-02', { properties: [] })
    const { user } = renderApp(`${project}/assets/a-02/relations`, api)

    await user.click((await findSection('Damage scenarios')).getByRole('button', { name: 'Add damage scenario' }))

    const dialog = within(await screen.findByRole('dialog'))
    const reason = 'Declare a cybersecurity property on the Definition tab first. Damage scenarios can only be linked or created for a declared property.'
    expect(dialog.getByRole('alert')).toHaveTextContent(reason)
    const create = dialog.getByRole('button', { name: 'Create new damage scenario…' })
    expect(create).toBeDisabled()
    expect(create).toHaveAccessibleDescription(reason)
  })

  it('explains the missing permission instead of offering changes', async () => {
    const api = createMockItemApi()
    const get = api.projects.get
    api.projects.get = async (id) => ({ ...await get(id), role: 'VIEWER' })
    renderApp(`${page}/relations`, api)

    const damage = await findSection('Damage scenarios')
    expect(await screen.findByText('You need edit access to create or link damage scenarios.')).toBeVisible()
    expect(damage.queryByRole('button', { name: 'Add damage scenario' })).not.toBeInTheDocument()
    expect(damage.getByRole('button', { name: 'DS-1 Integrity', pressed: true })).toBeDisabled()
  })

  it('only repeats the link when a created damage scenario could not be linked', async () => {
    const api = createMockItemApi()
    const { create, addAssetLinks } = api.damageScenarios
    const titles: string[] = []
    api.damageScenarios.create = async (projectId, body) => {
      titles.push(body.title)
      throw new CreatedWithoutLinksError(await create(projectId, { ...body, asset_properties: [] }), new ApiError(500, 'Server error'))
    }
    api.damageScenarios.addAssetLinks = fail
    const { user } = renderApp(`${page}/relations`, api)

    await user.click((await findSection('Damage scenarios')).getByRole('button', { name: 'Add damage scenario' }))
    await user.type(await screen.findByRole('textbox', { name: 'Search by name, ID, or type a new name' }), 'Light flickers')
    await user.click(screen.getByRole('button', { name: /Create "Light flickers"/ }))
    const dialog = within(await screen.findByRole('dialog', { name: 'New damage scenario' }))
    await user.click(dialog.getByRole('button', { name: 'Create & open' }))
    const message = /^DS-\d+ was created, but it could not be linked\. Please try again to link it\.$/
    expect(await dialog.findByRole('alert')).toHaveTextContent(message)

    // A failed retry keeps the error and the chance to try again.
    await user.click(dialog.getByRole('button', { name: 'Create & open' }))
    expect(await dialog.findByRole('alert')).toHaveTextContent(message)

    api.damageScenarios.addAssetLinks = addAssetLinks
    await user.click(dialog.getByRole('button', { name: 'Create & open' }))
    expect(await screen.findByRole('heading', { name: /Light flickers, Damage scenario/ })).toBeVisible()
    expect(titles).toEqual(['Light flickers'])
    expect((await api.assets.relations('headlamp', 'a-01')).damageScenarios).toContainEqual(
      expect.objectContaining({ name: 'Light flickers', linkedProperties: ['I', 'A'] }),
    )
  })

  it('keeps a property link that someone else added before the link is retried', async () => {
    const api = createMockItemApi()
    const { create } = api.damageScenarios
    api.damageScenarios.create = async (projectId, body) => {
      const created = await create(projectId, { ...body, asset_properties: [] })
      await api.damageScenarios.linkAsset(projectId, created.id, 'a-01', ['A'])
      throw new CreatedWithoutLinksError(created, new ApiError(500, 'Server error'))
    }
    const { user } = renderApp(`${page}/relations`, api)

    await user.click((await findSection('Damage scenarios')).getByRole('button', { name: 'Add damage scenario' }))
    await user.type(await screen.findByRole('textbox', { name: 'Search by name, ID, or type a new name' }), 'Light flickers')
    await user.click(screen.getByRole('button', { name: /Create "Light flickers"/ }))
    const dialog = within(await screen.findByRole('dialog', { name: 'New damage scenario' }))
    await user.click(dialog.getByRole('button', { name: /Availability/ }))
    await user.click(dialog.getByRole('button', { name: 'Create & open' }))
    await dialog.findByRole('alert')

    await user.click(dialog.getByRole('button', { name: 'Create & open' }))
    expect(await screen.findByRole('heading', { name: /Light flickers, Damage scenario/ })).toBeVisible()
    expect((await api.assets.relations('headlamp', 'a-01')).damageScenarios).toContainEqual(
      expect.objectContaining({ name: 'Light flickers', linkedProperties: ['I', 'A'] }),
    )
  })

  it('creates the damage scenario again when the unlinked one was removed after all', async () => {
    const api = createMockItemApi()
    const { create } = api.damageScenarios
    api.damageScenarios.create = async (projectId, body) => {
      // The removal reached the backend, but its response was lost.
      const removed = await create(projectId, { ...body, asset_properties: [] })
      await api.damageScenarios.delete(projectId, removed.id)
      api.damageScenarios.create = create
      throw new CreatedWithoutLinksError(removed, new ApiError(500, 'Server error'))
    }
    const { user } = renderApp(`${page}/relations`, api)

    await user.click((await findSection('Damage scenarios')).getByRole('button', { name: 'Add damage scenario' }))
    await user.type(await screen.findByRole('textbox', { name: 'Search by name, ID, or type a new name' }), 'Light flickers')
    await user.click(screen.getByRole('button', { name: /Create "Light flickers"/ }))
    const dialog = within(await screen.findByRole('dialog', { name: 'New damage scenario' }))
    await user.click(dialog.getByRole('button', { name: 'Create & open' }))
    expect(await dialog.findByRole('alert')).toHaveTextContent(/was created, but it could not be linked/)

    await user.click(dialog.getByRole('button', { name: 'Create & open' }))
    expect(await screen.findByRole('heading', { name: /Light flickers, Damage scenario/ })).toBeVisible()
    const named = (await api.content.damageScenarios('headlamp', 'i-01')).filter(({ name }) => name === 'Light flickers')
    expect(named).toHaveLength(1)
    expect((await api.assets.relations('headlamp', 'a-01')).damageScenarios).toContainEqual(
      expect.objectContaining({ id: named[0].id, linkedProperties: ['I', 'A'] }),
    )
  })

  it('keeps retrying the link while the created damage scenario exists', async () => {
    const api = createMockItemApi()
    const { create } = api.damageScenarios
    let creations = 0
    api.damageScenarios.create = async (projectId, body) => {
      creations += 1
      throw new CreatedWithoutLinksError(await create(projectId, { ...body, asset_properties: [] }), new ApiError(500, 'Server error'))
    }
    // For example, the linked property was removed elsewhere.
    api.damageScenarios.addAssetLinks = () => Promise.reject(new ApiError(404, 'Not found'))
    const { user } = renderApp(`${page}/relations`, api)

    await user.click((await findSection('Damage scenarios')).getByRole('button', { name: 'Add damage scenario' }))
    await user.type(await screen.findByRole('textbox', { name: 'Search by name, ID, or type a new name' }), 'Light flickers')
    await user.click(screen.getByRole('button', { name: /Create "Light flickers"/ }))
    const dialog = within(await screen.findByRole('dialog', { name: 'New damage scenario' }))
    await user.click(dialog.getByRole('button', { name: 'Create & open' }))
    await dialog.findByRole('alert')
    await user.click(dialog.getByRole('button', { name: 'Create & open' }))

    expect(await dialog.findByRole('alert')).toHaveTextContent(/was created, but it could not be linked/)
    expect(creations).toBe(1)
  })

  it('shows an error when a link cannot be changed', async () => {
    const api = createMockItemApi()
    api.damageScenarios.unlinkAsset = fail
    const { user } = renderApp(`${page}/relations`, api)

    await user.click((await findSection('Damage scenarios')).getByRole('button', { name: 'Remove link to DS-1 Headlamp turns off while driving at night' }))
    await user.click(within(await screen.findByRole('alertdialog')).getByRole('button', { name: 'Remove link' }))

    expect(await notifications().findByText('The link could not be changed. Please try again.')).toBeVisible()
  })
})
