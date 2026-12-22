import { act, fireEvent, screen, waitFor, within } from '@testing-library/react'
import { toast as sonner } from 'sonner'
import { afterEach, describe, expect, it } from 'vitest'
import { ApiError } from '../../api/errors'
import { mockProjects } from '@/test/mocks/data/projects'
import { createMockItemApi } from '@/test/mocks/mockItemApi'
import { createMockProjectApi } from '@/test/mocks/mockProjectApi'
import { openBranches, openTree } from '../../test/openTree'
import { renderApp } from '../../test/renderApp'

const project = '/projects/headlamp'
const tree = () => screen.getByRole('navigation', { name: 'Project elements' })
const row = (name: string | RegExp) => within(tree()).getByRole('link', { name }).closest('[data-filetree-row]')!

/** Drags the element of one row onto another, as the browser does with the pointer. */
function dragOnto(source: string | RegExp | Element, target: string | RegExp) {
  fireEvent.dragStart(source instanceof Element ? source : row(source))
  fireEvent.dragEnter(row(target))
  fireEvent.dragOver(row(target))
  fireEvent.drop(row(target))
}

const TS1 = 'TS-1 Spoofed headlamp command on the CAN bus, Threat scenario'
const toast = (text: string | RegExp) => screen.findByText(text)
/** Undo of the toast with the given title; sonner keeps closed toasts a moment for their exit animation. */
async function undo(title: string | RegExp) {
  await clickInToast(title, 'Undo')
}
async function clickInToast(title: string | RegExp, button: string) {
  const card = (await toast(title)).closest('[data-sonner-toast]') as HTMLElement
  fireEvent.click(within(card).getByRole('button', { name: button }))
}

// Sonner keeps its toasts outside React, so they would carry over into the next test.
afterEach(() => act(() => { sonner.dismiss() }))

async function withUnassignedDamageScenario() {
  const api = createMockItemApi()
  const ds = await api.damageScenarios.create('headlamp', { item_definition_id: 'i-01', title: 'Glare', asset_properties: [] })
  return { api, ds }
}

describe('linking by drag and drop in the tree', () => {
  it('links an unassigned damage scenario with all properties of the asset and undoes it', async () => {
    const { api, ds } = await withUnassignedDamageScenario()
    renderApp(`${project}/damage-scenarios/${ds.id}`, api)
    const assetLinks = async () => (await api.damageScenarios.relations('headlamp', ds.id)).assets.map((a) => [a.id, a.linkedProperties])
    await openTree()

    dragOnto(/ Glare, Damage scenario$/, 'AS-3 Camera image data, Asset')

    // No confirmation: the link is made right away and reported in a toast.
    expect(await toast(/^Damage scenario DS-\d+ linked to Asset AS-3$/)).toBeInTheDocument()
    expect(screen.getByText('Linked with I, A; change them on the Relations tab.')).toBeInTheDocument()
    expect(screen.queryByRole('dialog')).not.toBeInTheDocument()
    expect(await assetLinks()).toEqual([['a-03', ['I', 'A']]])
    // The tree shows it below the asset and no longer in "Unassigned".
    expect(await within(row('AS-3 Camera image data, Asset').parentElement!).findByRole('link', { name: / Glare, Damage scenario$/ })).toBeInTheDocument()
    expect(within(tree()).getAllByRole('link', { name: / Glare, Damage scenario$/ })).toHaveLength(1)
    expect(within(screen.getByRole('navigation', { name: 'Breadcrumbs' })).getByRole('link', { name: /AS-3/ })).toBeInTheDocument()

    await undo(/^Damage scenario DS-\d+ linked to Asset AS-3$/)
    expect(await toast('Undone, the links are as before.')).toBeInTheDocument()
    expect(await assetLinks()).toEqual([])
    await waitFor(() => expect(row('AS-3 Camera image data, Asset').parentElement!.querySelector('ul')).toBeNull())
  })

  it('adds the link and keeps the existing one', async () => {
    const api = createMockItemApi()
    const glare = await api.damageScenarios.create('headlamp', { item_definition_id: 'i-01', title: 'Glare', asset_properties: [{ asset_id: 'a-03', property: 'I' }] })
    renderApp(project, api)
    await openTree()

    dragOnto(TS1, / Glare, Damage scenario$/)

    expect(await toast(/^Threat scenario TS-1 also linked to Damage scenario DS-\d+$/)).toBeInTheDocument()
    expect((await api.threatScenarios.relations('headlamp', 'ts-01')).damageScenarios.map((d) => d.id).toSorted()).toEqual(['ds-01', glare.id].toSorted())
    // Below both now; from DS-1 it can only go to a damage scenario it is not linked to yet.
    await waitFor(() => {
      openBranches()
      expect(within(tree()).getAllByRole('link', { name: TS1 })).toHaveLength(2)
    })
    fireEvent.dragStart(within(row('DS-1 Headlamp turns off while driving at night, Damage scenario').parentElement!).getByRole('link', { name: TS1 }).closest('[data-filetree-row]')!)
    expect(row(/ Glare, Damage scenario$/)).not.toHaveAttribute('data-drop', 'target')
  })

  it('moves the element instead when asked in the toast and undoes the move', async () => {
    const api = createMockItemApi()
    const glare = await api.damageScenarios.create('headlamp', { item_definition_id: 'i-01', title: 'Glare', asset_properties: [{ asset_id: 'a-03', property: 'I' }] })
    const linkedTo = async () => (await api.threatScenarios.relations('headlamp', 'ts-01')).damageScenarios.map((d) => d.id).toSorted()
    renderApp(project, api)
    await openTree()

    dragOnto(TS1, / Glare, Damage scenario$/)
    // The move comes first, the undo stays next to it.
    const added = /^Threat scenario TS-1 also linked to Damage scenario DS-\d+$/
    const card = (await toast(added)).closest('[data-sonner-toast]') as HTMLElement
    expect(within(card).getAllByRole('button').map((button) => button.textContent)).toEqual(['Move', 'Undo'])
    await clickInToast(added, 'Move')

    expect(await toast(/^Threat scenario TS-1 moved from Damage scenario DS-1 to Damage scenario DS-\d+$/)).toBeInTheDocument()
    expect(await linkedTo()).toEqual([glare.id])
    await waitFor(() => {
      openBranches()
      expect(within(tree()).getAllByRole('link', { name: TS1 })).toHaveLength(1)
      expect(within(row(/ Glare, Damage scenario$/).parentElement!).getByRole('link', { name: TS1 })).toBeInTheDocument()
    })

    await undo(/moved from Damage scenario DS-1/)
    expect(await toast('Undone, the links are as before.')).toBeInTheDocument()
    expect(await linkedTo()).toEqual(['ds-01'])
  })

  it('gives a moved damage scenario its properties back on undo', async () => {
    const api = createMockItemApi()
    const glare = await api.damageScenarios.create('headlamp', { item_definition_id: 'i-01', title: 'Glare', asset_properties: [{ asset_id: 'a-03', property: 'I' }] })
    const assetLinks = async () => (await api.damageScenarios.relations('headlamp', glare.id)).assets.map((a) => [a.id, a.linkedProperties])
    renderApp(project, api)
    await openTree()

    dragOnto(/ Glare, Damage scenario$/, 'AS-4 Diagnostic session key, Asset')
    await clickInToast(/also linked to Asset AS-4$/, 'Move')
    expect(await toast(/^Damage scenario DS-\d+ moved from Asset AS-3 to Asset AS-4$/)).toBeInTheDocument()
    expect((await assetLinks()).map(([asset]) => asset)).toEqual(['a-04'])

    await undo(/moved from Asset AS-3/)
    await waitFor(async () => expect(await assetLinks()).toEqual([['a-03', ['I']]]))
  })

  it('gives a moved threat scenario the targets back that went with the old link on undo', async () => {
    const api = createMockItemApi()
    await api.damageScenarios.create('headlamp', { item_definition_id: 'i-01', title: 'Glare', asset_properties: [{ asset_id: 'a-03', property: 'I' }] })
    const targets = async () => (await api.threatScenarios.relations('headlamp', 'ts-01')).targets
    expect(await targets()).toEqual([{ assetId: 'a-01', property: 'I' }])
    renderApp(project, api)
    await openTree()

    dragOnto(TS1, / Glare, Damage scenario$/)
    await clickInToast(/^Threat scenario TS-1 also linked/, 'Move')
    await toast(/moved from Damage scenario DS-1/)
    expect(await targets()).toEqual([])

    await undo(/moved from Damage scenario DS-1/)
    expect(await toast('Undone, the links are as before.')).toBeInTheDocument()
    expect(await targets()).toEqual([{ assetId: 'a-01', property: 'I' }])
  })

  it('keeps both links and shows an error when the move fails', async () => {
    const api = createMockItemApi()
    const glare = await api.damageScenarios.create('headlamp', { item_definition_id: 'i-01', title: 'Glare', asset_properties: [{ asset_id: 'a-03', property: 'I' }] })
    api.threatScenarios.unlinkDamageScenario = () => Promise.reject(new ApiError(500, 'server'))
    renderApp(project, api)
    await openTree()

    dragOnto(TS1, / Glare, Damage scenario$/)
    await clickInToast(/^Threat scenario TS-1 also linked/, 'Move')

    expect(await toast(/^The move could not be saved\. Threat scenario TS-1 stays linked to Damage scenario DS-1 and Damage scenario DS-\d+\./)).toBeInTheDocument()
    expect((await api.threatScenarios.relations('headlamp', 'ts-01')).damageScenarios.map((d) => d.id).toSorted()).toEqual(['ds-01', glare.id].toSorted())
  })

  it('offers no asset without C / I / A properties as a target', async () => {
    const { api, ds } = await withUnassignedDamageScenario()
    const assets = api.content.assets
    api.content.assets = async (projectId, itemId) => (await assets(projectId, itemId)).map((a) => (a.id === 'a-02' ? { ...a, properties: [] } : a))
    renderApp(project, api)
    await openTree()

    await waitFor(() => {
      fireEvent.dragStart(row(/ Glare, Damage scenario$/))
      expect(row('AS-2 Body control ECU firmware, Asset')).not.toHaveAttribute('data-drop', 'target')
    })
    expect(row('AS-3 Camera image data, Asset')).toHaveAttribute('data-drop', 'target')
    fireEvent.drop(row('AS-2 Body control ECU firmware, Asset'))

    expect((await api.damageScenarios.relations('headlamp', ds.id)).assets).toEqual([])
  })

  it('gives each of several quick drops its own toast and undo', async () => {
    const { api, ds } = await withUnassignedDamageScenario()
    const other = await api.damageScenarios.create('headlamp', { item_definition_id: 'i-01', title: 'Dazzle', asset_properties: [] })
    renderApp(project, api)
    await openTree()

    // The second drop starts before the first request is done.
    dragOnto(/ Glare, Damage scenario$/, 'AS-3 Camera image data, Asset')
    dragOnto(/ Dazzle, Damage scenario$/, 'AS-4 Diagnostic session key, Asset')

    expect(await toast(/^Damage scenario DS-\d+ linked to Asset AS-3$/)).toBeInTheDocument()
    expect(await toast(/^Damage scenario DS-\d+ linked to Asset AS-4$/)).toBeInTheDocument()
    await undo(/linked to Asset AS-3$/)
    await waitFor(async () => expect((await api.damageScenarios.relations('headlamp', ds.id)).assets).toEqual([]))
    expect((await api.damageScenarios.relations('headlamp', other.id)).assets.map((a) => a.id)).toEqual(['a-04'])
  })

  it('leaves the links unchanged and shows an error when the request fails', async () => {
    const api = createMockItemApi()
    const glare = await api.damageScenarios.create('headlamp', { item_definition_id: 'i-01', title: 'Glare', asset_properties: [{ asset_id: 'a-03', property: 'I' }] })
    api.threatScenarios.linkDamageScenario = () => Promise.reject(new ApiError(500, 'server'))
    renderApp(project, api)
    await openTree()

    dragOnto(TS1, / Glare, Damage scenario$/)

    expect(await toast('The link could not be saved. The links are unchanged. Please try again.')).toBeInTheDocument()
    expect((await api.threatScenarios.relations('headlamp', 'ts-01')).damageScenarios.map((d) => d.id)).toEqual(['ds-01'])
    expect((await api.damageScenarios.relations('headlamp', glare.id)).threatScenarios).toEqual([])
  })

  it('reports an undo that fails', async () => {
    const { api } = await withUnassignedDamageScenario()
    renderApp(project, api)
    await openTree()
    dragOnto(/ Glare, Damage scenario$/, 'AS-3 Camera image data, Asset')
    api.damageScenarios.unlinkAsset = () => Promise.reject(new ApiError(500, 'server'))
    await undo(/linked to Asset AS-3$/)

    expect(await toast('The change could not be undone. Please change the links on the Relations tab.')).toBeInTheDocument()
  })

  it('drags nothing in a read-only project', async () => {
    const projects = createMockProjectApi(mockProjects.map((p) => (p.id === 'headlamp' ? { ...p, archived: true } : p)))
    renderApp(project, createMockItemApi(), projects)

    await screen.findByText(/This project is archived and read-only\./)
    expect(tree().querySelectorAll('[draggable]')).toHaveLength(0)
  })
})
