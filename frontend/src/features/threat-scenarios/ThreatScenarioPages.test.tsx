import { notifications } from '@/test/notifications'
import { act, screen, waitFor, within } from '@testing-library/react'
import { describe, expect, it } from 'vitest'
import { ApiError } from '../../api/errors'
import { createMockItemApi } from '@/test/mocks/mockItemApi'
import { holdRequest } from '../../test/holdRequest'
import { openTree } from '../../test/openTree'
import { renderApp } from '../../test/renderApp'
import { formatEntityId } from '../workspace/entities'

const project = '/projects/headlamp'
const page = `${project}/threat-scenarios/ts-01`
const DS01 = 'DS-1 Headlamp turns off while driving at night'

const tree = () => screen.getByRole('navigation', { name: 'Project elements' })
const section = (name: string) => within(screen.getByRole('region', { name }))
const findSection = async (name: string) => within(await screen.findByRole('region', { name }))
const findTargets = async () => within(await screen.findByRole('group', { name: 'Targeted assets and compromised properties' }))
const fail = () => Promise.reject(new ApiError(500, 'Server error'))
const conflict = 'This record has changed. Reload the page and review the latest version before trying again.'

/** The mock threat scenarios have no version; the backend's raise theirs with every change. */
function withVersion(api: ReturnType<typeof createMockItemApi>, version: number) {
  const get = api.threatScenarios.get
  api.threatScenarios.get = async (projectId, id) => ({ ...await get(projectId, id), version })
  return api
}

async function removeLink(user: ReturnType<typeof renderApp>['user'], sectionName: string, name: string) {
  await user.click((await findSection(sectionName)).getByRole('button', { name: `Remove link to ${name}` }))
  await user.click(within(await screen.findByRole('alertdialog')).getByRole('button', { name: 'Remove link' }))
}

/** A second damage scenario with both properties of AS-1, so a target can be switched. */
async function apiWithSecondScenario() {
  const api = createMockItemApi()
  const second = await api.damageScenarios.create('headlamp', {
    item_definition_id: 'i-01',
    title: 'Glare for oncoming traffic',
    asset_properties: [{ asset_id: 'a-03', property: 'I' }],
  })
  return { api, second }
}

describe('threat scenario page', () => {
  it('shows the tabs of the wireframe with Definition as default and the number of relations', async () => {
    renderApp(page)

    expect(await screen.findByRole('heading', { name: 'Spoofed headlamp command on the CAN bus, Threat scenario TS-1' })).toBeInTheDocument()
    const tabs = within(screen.getByRole('navigation', { name: 'Threat scenario tabs' }))
    expect(tabs.getByRole('link', { name: 'Definition' })).toHaveAttribute('aria-current', 'page')
    expect(tabs.getByRole('link', { name: 'Risks' })).toHaveAttribute('href', `${page}/risks`)
    expect(tabs.getByRole('link', { name: 'Treatment' })).toHaveAttribute('href', `${page}/treatment`)
    expect(await tabs.findByRole('link', { name: 'Relations 3' })).toHaveAttribute('href', `${page}/relations`)
  })

  it('keeps the treatment tab as a placeholder', async () => {
    renderApp(`${page}/treatment`)

    expect(await screen.findByText('Treatment: not implemented yet')).toBeInTheDocument()
  })

  it('shows a not-found state for unknown threat scenarios', async () => {
    renderApp(`${project}/threat-scenarios/nope`)

    expect(await screen.findByRole('heading', { name: 'Threat scenario not found' })).toBeInTheDocument()
  })

  it('shows an error when the threat scenario cannot be loaded', async () => {
    const api = createMockItemApi()
    api.threatScenarios.get = fail
    renderApp(page, api)

    expect(await screen.findByText('The threat scenario could not be loaded.')).toBeInTheDocument()
  })
})

describe('delete threat scenario', () => {
  const title = 'Spoofed headlamp command on the CAN bus'

  it('names the threat scenario and what is deleted with it, and keeps it on cancel', async () => {
    const { user, api } = renderApp(page)

    await user.click(await screen.findByRole('button', { name: 'Delete threat scenario' }))
    const dialog = screen.getByRole('alertdialog', { name: `Delete "${title}"?` })
    expect(dialog).toHaveTextContent('the damage scenarios and attack paths themselves remain.')
    await user.click(within(dialog).getByRole('button', { name: 'Cancel' }))

    expect(screen.queryByRole('alertdialog')).not.toBeInTheDocument()
    expect((await api.threatScenarios.get('headlamp', 'ts-01')).title).toBe(title)
  })

  it('deletes the threat scenario, removes it from the tree and returns to its item', async () => {
    const { user, api } = renderApp(page)

    await user.click(await screen.findByRole('button', { name: 'Delete threat scenario' }))
    await user.click(within(screen.getByRole('alertdialog')).getByRole('button', { name: 'Delete threat scenario' }))

    await waitFor(() => expect(screen.getByTestId('location')).toHaveTextContent(new RegExp(`^${project}/items/i-01$`)))
    await waitFor(() => expect(within(tree()).queryByRole('link', { name: new RegExp(title) })).not.toBeInTheDocument())
    await expect(api.threatScenarios.get('headlamp', 'ts-01')).rejects.toMatchObject({ status: 404 })
  })

  it('keeps the dialog open and shows an error when deleting fails', async () => {
    const api = createMockItemApi()
    api.threatScenarios.delete = fail
    const { user } = renderApp(page, api)

    await user.click(await screen.findByRole('button', { name: 'Delete threat scenario' }))
    const dialog = screen.getByRole('alertdialog')
    await user.click(within(dialog).getByRole('button', { name: 'Delete threat scenario' }))

    expect(await within(dialog).findByRole('alert')).toHaveTextContent('The threat scenario could not be deleted.')
  })

  it('deletes the version that was shown and reports when the threat scenario changed meanwhile', async () => {
    const api = withVersion(createMockItemApi(), 7)
    let deleted: number | undefined
    api.threatScenarios.delete = async (_projectId, _id, version) => {
      deleted = version
      throw new ApiError(412, 'Precondition Failed')
    }
    const { user } = renderApp(page, api)

    await user.click(await screen.findByRole('button', { name: 'Delete threat scenario' }))
    const dialog = screen.getByRole('alertdialog')
    await user.click(within(dialog).getByRole('button', { name: 'Delete threat scenario' }))

    expect(await within(dialog).findByRole('alert')).toHaveTextContent(conflict)
    expect(deleted).toBe(7)
  })
})

/** A threat scenario of a project from the backend: its damage scenarios and attack paths are not connected yet (#254). */
/** A threat scenario of a project that is not the example project, linked to the damage scenarios `linked` creates. */
async function renderRealThreatScenario(path = '', api = createMockItemApi(), linked = async (_itemId: string): Promise<string[]> => []) {
  const item = await api.items.create('battery-security', { name: 'Battery ECU', scope_type: 'ITEM' })
  const damageScenarioIds = await linked(item.id)
  const scenario = await api.threatScenarios.create('battery-security', { item_definition_id: item.id, title: 'Forged cell voltages', damage_scenario_ids: damageScenarioIds })
  return renderApp(`/projects/battery-security/threat-scenarios/${scenario.id}${path}`, api)
}

describe('threat scenario of a project from the backend', () => {
  it('shows it as unassigned in the tree with its fields and targets', async () => {
    await renderRealThreatScenario()

    expect(await screen.findByLabelText(/Name/)).toHaveValue('Forged cell voltages')
    expect(await findTargets()).toBeDefined()
    expect(await within(tree()).findByRole('link', { name: /TS-\d+ Forged cell voltages/ })).toBeInTheDocument()
  })

  it('shows Relations with the number of linked damage scenarios and attack paths, and the Risks tab', async () => {
    const api = createMockItemApi()
    const { user } = await renderRealThreatScenario('/relations', api, async (itemId) => {
      const damage = await api.damageScenarios.create('battery-security', { item_definition_id: itemId, title: 'Battery fire', asset_properties: [] })
      return [damage.id]
    })

    expect(await screen.findByRole('link', { name: 'Relations 1' })).toBeInTheDocument()
    expect(await findSection('Damage scenarios')).toBeDefined()
    await user.click(screen.getByRole('link', { name: 'Risks' }))
    // Without impact ratings and attack paths the tab says what is missing, instead of a placeholder.
    expect(await within(screen.getByRole('main')).findByRole('link', { name: /DS-\d+ Battery fire/ })).toBeInTheDocument()
    expect(screen.queryByText('Risks: not implemented yet')).not.toBeInTheDocument()
  })
})

describe('threat scenario definition', () => {
  it('shows the stored fields', async () => {
    renderApp(page)

    expect(await screen.findByLabelText(/Name/)).toHaveDisplayValue('Spoofed headlamp command on the CAN bus')
    expect(screen.getByLabelText('Cause of compromise')).toHaveDisplayValue('Spoofing of CAN messages')
    expect(screen.getByLabelText('Elicitation')).toHaveDisplayValue('STRIDE')
    expect(screen.getByLabelText('Technical notes')).toHaveDisplayValue('Needs access to the vehicle CAN bus behind the gateway.')
  })

  it('edits and saves the definition and renames the threat scenario in the tree', async () => {
    const { user, api } = renderApp(page)
    const name = await screen.findByLabelText(/Name/)
    expect(screen.getByRole('button', { name: 'Saved' })).toBeDisabled()

    await user.clear(name)
    await user.type(name, ' Forged low beam command ')
    await user.clear(screen.getByLabelText('Cause of compromise'))
    await user.selectOptions(screen.getByLabelText('Elicitation'), 'Select…')
    await user.clear(screen.getByLabelText('Technical notes'))
    await user.type(screen.getByLabelText('Technical notes'), 'Attacker with OBD access')
    await user.click(screen.getByRole('button', { name: 'Save' }))

    expect((await notifications().findAllByText(/^Threat scenario .+ saved$/)).at(-1)).toBeInTheDocument()
    expect(await screen.findByRole('heading', { name: 'Forged low beam command, Threat scenario TS-1' })).toBeInTheDocument()
    expect(await within(tree()).findByRole('link', { name: /TS-1 Forged low beam command/ })).toBeInTheDocument()
    expect(await api.threatScenarios.get('headlamp', 'ts-01')).toMatchObject({ title: 'Forged low beam command', cause_of_compromise: null, elicitation_method: null, technical_notes: 'Attacker with OBD access' })
  })

  it('does not save a definition without a name', async () => {
    const { user } = renderApp(page)
    await user.clear(await screen.findByLabelText(/Name/))

    await user.click(screen.getByRole('button', { name: 'Save' }))

    expect(screen.getByLabelText(/Name/)).toHaveAccessibleDescription('Name is required.')
  })

  it('shows an error and keeps the edits when saving fails', async () => {
    const api = createMockItemApi()
    api.threatScenarios.update = fail
    const { user } = renderApp(page, api)
    await user.type(await screen.findByLabelText('Cause of compromise'), ' via gateway')

    await user.click(screen.getByRole('button', { name: 'Save' }))

    expect(await screen.findByRole('alert')).toHaveTextContent('could not be saved')
    expect(screen.getByLabelText('Cause of compromise')).toHaveDisplayValue('Spoofing of CAN messages via gateway')
  })

  it('saves against the version that was shown and reports when the threat scenario changed meanwhile', async () => {
    const api = withVersion(createMockItemApi(), 7)
    let saved: number | undefined
    api.threatScenarios.update = async (_projectId, _id, _body, version) => {
      saved = version
      throw new ApiError(412, 'Precondition Failed')
    }
    const { user } = renderApp(page, api)

    await user.type(await screen.findByLabelText('Technical notes'), '!')
    await user.click(screen.getByRole('button', { name: 'Save' }))

    expect(await screen.findByRole('alert')).toHaveTextContent(conflict)
    expect(saved).toBe(7)
  })

  it('keeps Save disabled while saving the fields and keeps the edits made meanwhile', async () => {
    const api = createMockItemApi()
    const update = holdRequest(api.threatScenarios.update)
    api.threatScenarios.update = update.held
    const { user } = renderApp(page, api)
    const cause = await screen.findByLabelText('Cause of compromise')
    await user.type(cause, ' via gateway')
    await user.click(screen.getByRole('button', { name: 'Save' }))

    await user.type(cause, ' twice')
    expect(screen.getByRole('button', { name: 'Saving…' })).toBeDisabled()
    await act(() => update.release())

    expect(cause).toHaveDisplayValue('Spoofing of CAN messages via gateway twice')
    expect(screen.getByRole('button', { name: 'Save' })).toBeEnabled()
    expect(update.calls).toBe(1)
    expect((await api.threatScenarios.get('headlamp', 'ts-01')).cause_of_compromise).toBe('Spoofing of CAN messages via gateway')
  })

  it('lists the asset properties with the current target and has no damage scenario management', async () => {
    renderApp(page)

    const field = await findTargets()
    expect(field.getByRole('checkbox', { name: 'AS-1 Headlamp on/off command · Integrity' })).toBeChecked()
    expect(field.getByRole('checkbox', { name: 'AS-1 Headlamp on/off command · Availability' })).not.toBeChecked()
    expect(screen.queryByRole('button', { name: 'Add damage scenario' })).not.toBeInTheDocument()
  })

  it('groups the targets by damage scenario and keeps the choice of an asset in sync', async () => {
    const api = createMockItemApi()
    const second = await api.damageScenarios.create('headlamp', {
      item_definition_id: 'i-01',
      title: 'Headlamp cannot be switched on',
      asset_properties: [{ asset_id: 'a-01', property: 'A' }],
    })
    await api.threatScenarios.linkDamageScenario('headlamp', 'ts-01', second.id)
    const { user } = renderApp(page, api)
    const field = await findTargets()
    const firstGroup = within(field.getByRole('group', { name: DS01 }))
    const secondGroup = within(field.getByRole('group', { name: `${formatEntityId(second.code)} Headlamp cannot be switched on` }))
    expect(firstGroup.getAllByRole('checkbox')).toHaveLength(2)
    expect(secondGroup.getAllByRole('checkbox')).toHaveLength(1)

    await user.click(secondGroup.getByRole('checkbox', { name: /· Availability/ }))

    expect(firstGroup.getByRole('checkbox', { name: /· Availability/ })).toBeChecked()
    expect(firstGroup.getByRole('checkbox', { name: /· Integrity/ })).toBeChecked()
  })

  it('says when no asset leads to a linked damage scenario', async () => {
    const api = createMockItemApi()
    await api.damageScenarios.unlinkAsset('headlamp', 'ds-01', 'a-01')
    renderApp(page, api)

    expect((await findTargets()).getByText('No asset leads to this damage scenario yet.')).toBeInTheDocument()
  })

  it('saves a changed target with the footer Save button', async () => {
    const { user, api } = renderApp(page)
    const field = await findTargets()
    const save = screen.getByRole('button', { name: 'Saved' })
    expect(field.getByRole('checkbox', { name: /· Integrity/ }).compareDocumentPosition(save) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy()

    await user.click(field.getByRole('checkbox', { name: /· Availability/ }))

    expect(field.getByRole('checkbox', { name: /· Availability/ })).toBeChecked()
    expect((await api.threatScenarios.relations('headlamp', 'ts-01')).targets).toEqual([{ assetId: 'a-01', property: 'I' }])

    await user.click(save)

    expect((await notifications().findAllByText(/^Threat scenario .+ saved$/)).at(-1)).toBeInTheDocument()
    expect((await api.threatScenarios.relations('headlamp', 'ts-01')).targets).toEqual([
      { assetId: 'a-01', property: 'I' },
      { assetId: 'a-01', property: 'A' },
    ])
  })

  it('counts going back to the saved target as no change', async () => {
    const { user } = renderApp(page)
    const field = await findTargets()
    const save = screen.getByRole('button', { name: 'Saved' })

    await user.click(field.getByRole('checkbox', { name: /· Availability/ }))
    expect(save).toBeEnabled()
    await user.click(field.getByRole('checkbox', { name: /· Availability/ }))

    expect(save).toBeDisabled()
  })

  it('saves a draft without any target', async () => {
    const { user, api } = renderApp(page)
    const field = await findTargets()

    await user.click(field.getByRole('checkbox', { name: /· Integrity/ }))

    expect(field.getByRole('checkbox', { name: /· Integrity/ })).not.toBeChecked()
    await user.click(screen.getByRole('button', { name: 'Save' }))
    expect((await notifications().findAllByText(/^Threat scenario .+ saved$/)).at(-1)).toBeInTheDocument()
    expect((await api.threatScenarios.relations('headlamp', 'ts-01')).targets).toEqual([])
  })

  it('drops a target that was removed elsewhere while the tab was closed, so saving still works', async () => {
    const { user, api } = renderApp(page)
    await findTargets()
    await user.click(within(tree()).getByRole('link', { name: /DS-1/ }))
    await user.click(await screen.findByRole('link', { name: /^Relations/ }))
    await user.click(await (await findSection('Assets')).findByRole('button', { name: 'AS-1 Integrity' }))
    await waitFor(async () => expect((await api.threatScenarios.relations('headlamp', 'ts-01')).targets).toEqual([]))

    await user.click(within(tree()).getByRole('link', { name: /TS-1/ }))
    await user.click(await screen.findByRole('link', { name: 'Definition' }))
    await user.type(await screen.findByLabelText('Cause of compromise'), ' via gateway')
    await user.click(screen.getByRole('button', { name: 'Save' }))

    expect((await notifications().findAllByText(/^Threat scenario .+ saved$/)).at(-1)).toBeInTheDocument()
  })

  it('points to the Relations tab while no damage scenario is linked', async () => {
    renderApp(`${project}/threat-scenarios/ts-02`)

    const field = await findTargets()
    expect(field.getByRole('link', { name: 'Link a damage scenario on the Relations tab' })).toHaveAttribute('href', `${project}/threat-scenarios/ts-02/relations`)
  })

  it('shows an error and keeps the selection when saving the targets fails', async () => {
    const api = createMockItemApi()
    api.threatScenarios.setTargets = fail
    const { user } = renderApp(page, api)
    const field = await findTargets()

    await user.click(field.getByRole('checkbox', { name: /· Availability/ }))
    await user.click(screen.getByRole('button', { name: 'Save' }))

    expect(await screen.findByRole('alert')).toHaveTextContent('could not be saved')
    expect(field.getByRole('checkbox', { name: /· Availability/ })).toBeChecked()
  })

  it('refreshes the saved targets when saving them fails after part was saved', async () => {
    const api = createMockItemApi()
    const setTargets = api.threatScenarios.setTargets
    // The backend removes the old link before it fails to add the new one.
    api.threatScenarios.setTargets = async (projectId, id) => {
      await setTargets(projectId, id, [])
      throw new ApiError(500, 'Server error')
    }
    const { user } = renderApp(page, api)
    const field = await findTargets()
    await user.click(field.getByRole('checkbox', { name: /· Availability/ }))
    await user.click(screen.getByRole('button', { name: 'Save' }))
    expect(await screen.findByRole('alert')).toHaveTextContent('could not be saved')

    // Going back to the targets shown before is a change now, since the backend has none of them anymore.
    await user.click(field.getByRole('checkbox', { name: /· Availability/ }))
    await waitFor(() => expect(screen.getByRole('button', { name: 'Save' })).toBeEnabled())
    api.threatScenarios.setTargets = setTargets
    await user.click(screen.getByRole('button', { name: 'Save' }))

    expect((await notifications().findAllByText(/^Threat scenario .+ saved$/)).at(-1)).toBeInTheDocument()
    expect((await api.threatScenarios.relations('headlamp', 'ts-01')).targets).toEqual([{ assetId: 'a-01', property: 'I' }])
  })

  it('keeps Save disabled while saving the targets and keeps the selection made meanwhile', async () => {
    const api = createMockItemApi()
    const setTargets = holdRequest(api.threatScenarios.setTargets)
    api.threatScenarios.setTargets = setTargets.held
    const { user } = renderApp(page, api)
    const field = await findTargets()
    await user.click(field.getByRole('checkbox', { name: /· Availability/ }))
    await user.click(screen.getByRole('button', { name: 'Save' }))

    await user.click(field.getByRole('checkbox', { name: /· Integrity/ }))
    expect(screen.getByRole('button', { name: 'Saving…' })).toBeDisabled()
    await act(() => setTargets.release())

    expect(field.getByRole('checkbox', { name: /· Integrity/ })).not.toBeChecked()
    expect(field.getByRole('checkbox', { name: /· Availability/ })).toBeChecked()
    expect(screen.getByRole('button', { name: 'Save' })).toBeEnabled()
    expect(setTargets.calls).toBe(1)
    expect((await api.threatScenarios.relations('headlamp', 'ts-01')).targets).toEqual([
      { assetId: 'a-01', property: 'I' },
      { assetId: 'a-01', property: 'A' },
    ])
  })

  it('saves only the changed parts, so a notes edit does not fail on the targets', async () => {
    const api = createMockItemApi()
    api.threatScenarios.setTargets = fail
    const { user } = renderApp(page, api)
    await user.type(await screen.findByLabelText('Technical notes'), ' Needs a CAN adapter.')

    await user.click(screen.getByRole('button', { name: 'Save' }))

    expect((await notifications().findAllByText(/^Threat scenario .+ saved$/)).at(-1)).toBeInTheDocument()
  })

  it('keeps the saved fields when only the targets fail and retries only the targets', async () => {
    const api = createMockItemApi()
    const setTargets = api.threatScenarios.setTargets
    api.threatScenarios.setTargets = fail
    const { user } = renderApp(page, api)
    const name = await screen.findByLabelText(/Name/)
    await user.clear(name)
    await user.type(name, 'Forged low beam command')
    await user.click((await findTargets()).getByRole('checkbox', { name: /· Availability/ }))

    await user.click(screen.getByRole('button', { name: 'Save' }))

    expect(await screen.findByRole('alert')).toHaveTextContent('The fields were saved, but the targets could not be saved.')
    expect(await screen.findByRole('heading', { name: 'Forged low beam command, Threat scenario TS-1' })).toBeInTheDocument()
    expect(await within(tree()).findByRole('link', { name: /TS-1 Forged low beam command/ })).toBeInTheDocument()

    api.threatScenarios.update = fail
    api.threatScenarios.setTargets = setTargets
    await user.click(screen.getByRole('button', { name: 'Save' }))

    expect((await notifications().findAllByText(/^Threat scenario .+ saved$/)).at(-1)).toBeInTheDocument()
    expect((await api.threatScenarios.relations('headlamp', 'ts-01')).targets).toEqual([
      { assetId: 'a-01', property: 'I' },
      { assetId: 'a-01', property: 'A' },
    ])
  })

  it('takes over targets the server dropped after the form started from cached ones', async () => {
    const { user, api } = renderApp(page)
    await findTargets()
    // Unlinking and linking again on the damage scenario brings the cause back, but not the target.
    await user.click(within(tree()).getByRole('link', { name: /DS-1/ }))
    await user.click(await screen.findByRole('link', { name: /^Relations/ }))
    await removeLink(user, 'Threat scenarios', 'TS-1 Spoofed headlamp command on the CAN bus')
    await user.click((await findSection('Threat scenarios')).getByRole('button', { name: 'Add threat scenario' }))
    await user.click(within(await screen.findByRole('dialog', { name: 'Add threat scenario' })).getByRole('button', { name: /TS-1/ }))
    await waitFor(async () => expect((await api.threatScenarios.relations('headlamp', 'ts-01')).damageScenarios).toHaveLength(1))
    expect((await api.threatScenarios.relations('headlamp', 'ts-01')).targets).toEqual([])

    await user.click(within(tree()).getByRole('link', { name: /TS-1/ }))

    const field = await findTargets()
    await waitFor(() => expect(field.getByRole('checkbox', { name: /· Integrity/ })).not.toBeChecked())
    expect(screen.getByRole('button', { name: 'Saved' })).toBeDisabled()
  })

  it('shows an error when the targets cannot be loaded', async () => {
    const api = createMockItemApi()
    api.threatScenarios.relations = fail
    renderApp(page, api)

    expect(await screen.findByText('The targets could not be loaded.')).toBeInTheDocument()
  })

  it('shows a loading state until the targets arrive', async () => {
    const api = createMockItemApi()
    api.threatScenarios.relations = () => new Promise(() => undefined)
    renderApp(page, api)

    expect(await screen.findByText('Loading targets…')).toBeInTheDocument()
  })
})

describe('threat scenario relations', () => {
  const relations = `${page}/relations`

  it('lists the damage scenarios above and the attack paths below in the hierarchy', async () => {
    renderApp(relations)

    const damage = await findSection('Damage scenarios')
    expect(damage.getByTitle('Above in the hierarchy')).toBeInTheDocument()
    expect(damage.getByRole('link', { name: 'Headlamp turns off while driving at night' })).toHaveAttribute('href', `${project}/damage-scenarios/ds-01`)
    const paths = section('Attack paths')
    expect(paths.getByTitle('Below in the hierarchy')).toBeInTheDocument()
    expect(paths.getAllByRole('listitem')).toHaveLength(2)
  })

  it('adds an attack path and shows it in the tree and the tab count', async () => {
    const { user } = renderApp(relations)

    await user.click((await findSection('Attack paths')).getByRole('button', { name: 'Add attack path' }))
    await user.click(within(await screen.findByRole('dialog', { name: 'Add attack path' })).getByRole('button', { name: /AP-3/ }))

    expect(await section('Attack paths').findByRole('link', { name: 'Manipulated firmware update in the workshop' })).toBeInTheDocument()
    await openTree()
    expect(await within(tree()).findByRole('link', { name: /AP-3/ })).toBeInTheDocument()
    expect(await screen.findByRole('link', { name: 'Relations 4' })).toBeInTheDocument()
  })

  it('removes an attack path link, moves the attack path to "Unassigned" and keeps it available', async () => {
    const { user, api } = renderApp(relations)

    await removeLink(user, 'Attack paths', 'AP-1 Compromised navigation ECU via cellular')

    await waitFor(() => expect(section('Attack paths').getAllByRole('listitem')).toHaveLength(1))
    await openTree()
    expect(await within(within(tree()).getByRole('list', { name: 'Attack paths in IT-1 Headlamp system' })).findByRole('link', { name: /AP-1/ })).toBeInTheDocument()
    expect(within(tree()).getAllByRole('link', { name: /AP-1/ })).toHaveLength(1)
    expect(await api.content.attackPaths('headlamp', 'i-01')).toContainEqual(expect.objectContaining({ code: 'AP-1' }))
  })

  it('creates a damage scenario from the add dialog with the typed name and links it', async () => {
    const { user, api } = renderApp(relations)
    await user.click((await findSection('Damage scenarios')).getByRole('button', { name: 'Add damage scenario' }))
    const picker = within(await screen.findByRole('dialog', { name: 'Add damage scenario' }))

    await user.type(picker.getByRole('textbox'), 'Headlamp flickers')
    await user.click(picker.getByRole('button', { name: 'Create "Headlamp flickers" as new damage scenario…' }))

    const dialog = within(await screen.findByRole('dialog', { name: 'New damage scenario' }))
    expect(dialog.getByLabelText(/Name/)).toHaveDisplayValue('Headlamp flickers')
    // The link only works within the item of the threat scenario.
    expect(dialog.getByLabelText('Item')).toBeDisabled()
    await user.click(dialog.getByRole('button', { name: 'Add asset' }))
    await user.click(await screen.findByRole('option', { name: /AS-3 Camera image data/ }))
    await user.click(dialog.getByRole('button', { name: 'Create & open' }))

    expect(await screen.findByRole('heading', { name: 'Headlamp flickers, Damage scenario DS-2' })).toBeInTheDocument()
    expect((await api.threatScenarios.relations('headlamp', 'ts-01')).damageScenarios.map((ds) => ds.code)).toEqual(['DS-1', 'DS-2'])
  })

  it('only links on retry when linking a new damage scenario fails, so it is not created twice', async () => {
    const api = createMockItemApi()
    const linkDamageScenario = api.threatScenarios.linkDamageScenario
    api.threatScenarios.linkDamageScenario = fail
    const { user } = renderApp(relations, api)
    await user.click((await findSection('Damage scenarios')).getByRole('button', { name: 'Add damage scenario' }))
    const picker = within(await screen.findByRole('dialog', { name: 'Add damage scenario' }))
    await user.type(picker.getByRole('textbox'), 'Headlamp flickers')
    await user.click(picker.getByRole('button', { name: 'Create "Headlamp flickers" as new damage scenario…' }))
    const dialog = within(await screen.findByRole('dialog', { name: 'New damage scenario' }))
    await user.click(dialog.getByRole('button', { name: 'Add asset' }))
    await user.click(await screen.findByRole('option', { name: /AS-3 Camera image data/ }))

    await user.click(dialog.getByRole('button', { name: 'Create & open' }))

    expect(await dialog.findByRole('alert')).toHaveTextContent('DS-2 was created, but it could not be linked.')
    expect(dialog.getByLabelText(/Name/)).toHaveAttribute('readonly')
    expect(dialog.getByRole('button', { name: 'Add asset' })).toBeDisabled()

    api.threatScenarios.linkDamageScenario = linkDamageScenario
    await user.click(dialog.getByRole('button', { name: 'Create & open' }))

    expect(await screen.findByRole('heading', { name: 'Headlamp flickers, Damage scenario DS-2' })).toBeInTheDocument()
    expect((await api.threatScenarios.relations('headlamp', 'ts-01')).damageScenarios.map((ds) => ds.code)).toEqual(['DS-1', 'DS-2'])
    expect((await api.content.damageScenarios('headlamp', 'i-01')).map((ds) => ds.code)).toEqual(['DS-1', 'DS-2'])
  })

  it('adds a damage scenario and offers its causes as targets on the Definition tab', async () => {
    const { api, second } = await apiWithSecondScenario()
    const { user } = renderApp(relations, api)

    await user.click((await findSection('Damage scenarios')).getByRole('button', { name: 'Add damage scenario' }))
    await user.click(within(await screen.findByRole('dialog', { name: 'Add damage scenario' })).getByRole('button', { name: new RegExp(formatEntityId(second.code)) }))
    await section('Damage scenarios').findByRole('link', { name: 'Glare for oncoming traffic' })
    await user.click(screen.getByRole('link', { name: 'Definition' }))

    expect((await findTargets()).getByRole('checkbox', { name: 'AS-3 Camera image data · Integrity' })).not.toBeChecked()
  })

  it('removes the target together with the link to its damage scenario after a warning', async () => {
    const { user, api } = renderApp(relations)

    await user.click((await findSection('Damage scenarios')).getByRole('button', { name: `Remove link to ${DS01}` }))
    const dialog = await screen.findByRole('alertdialog')
    expect(dialog).toHaveAccessibleDescription(
      'The element stays in the project. The link and any threat scenario targets that depend on it are removed.',
    )
    await user.click(within(dialog).getByRole('button', { name: 'Remove link' }))

    expect(await section('Damage scenarios').findByText('No damage scenarios linked yet.')).toBeInTheDocument()
    expect((await api.threatScenarios.relations('headlamp', 'ts-01')).targets).toEqual([])
  })

  it('shows an error and keeps the links when saving fails', async () => {
    const api = createMockItemApi()
    api.threatScenarios.linkAttackPath = fail
    const { user } = renderApp(relations, api)

    await user.click((await findSection('Attack paths')).getByRole('button', { name: 'Add attack path' }))
    await user.click(within(await screen.findByRole('dialog', { name: 'Add attack path' })).getByRole('button', { name: /AP-3/ }))

    expect(await notifications().findByText('The link could not be changed. Please try again.')).toBeVisible()
    expect(section('Attack paths').getAllByRole('listitem')).toHaveLength(2)
  })

  it('shows an error when the relations cannot be loaded', async () => {
    const api = createMockItemApi()
    api.threatScenarios.relations = fail
    renderApp(relations, api)

    expect(await screen.findByText('The relations could not be loaded.')).toBeInTheDocument()
  })

  it('shows a loading state until the relations arrive', async () => {
    const api = createMockItemApi()
    api.threatScenarios.relations = () => new Promise(() => undefined)
    renderApp(relations, api)

    expect(await screen.findByText('Loading relations…')).toBeInTheDocument()
  })
})
