import { QueryClient } from '@tanstack/react-query'
import { act, fireEvent, screen, waitFor, within } from '@testing-library/react'
import { http, HttpResponse } from 'msw'
import { setupServer } from 'msw/node'
import { toast as sonner } from 'sonner'
import { afterAll, afterEach, beforeAll, describe, expect, it } from 'vitest'
import { createApiClient } from '../../api/client'
import { createItemApi } from '../../api/items'
import { createMockItemApi } from '@/test/mocks/mockItemApi'
import { openBranches, openTree } from '../../test/openTree'
import { renderApp } from '../../test/renderApp'

// The tree of a project from the backend, with the links stored behind the routes. `useTreeLinkToast.test.tsx` covers the
// toasts with the example project.

const baseUrl = 'http://api.test'
const server = setupServer()
beforeAll(() => server.listen({ onUnhandledFrame: 'error' }))
afterEach(() => {
  server.resetHandlers()
  // Sonner keeps its toasts outside React, so they would carry over into the next test.
  act(() => { sonner.dismiss() })
})
afterAll(() => server.close())

type Link = Record<string, string | number>

/** An item with AS-1 (I) and AS-2 (A), DS-1 linked to AS-1, DS-2 to AS-2, TS-1 linked to DS-1 and targeting AS-1 / I, AP-1 linked to TS-1. */
async function setup(page = '') {
  const mock = createMockItemApi()
  const project = await mock.projects.create({ name: 'Backend project' })
  const item = { id: 'item-1', name: 'ECU', tara_project_id: project.id, display_id: 'IT-1', version: 1, scope_type: 'ITEM', created_at: '2026-11-29T10:00:00Z' }
  const inItem = `${baseUrl}/api/v1/item-definitions/${item.id}`
  const element = (id: string, code: string, name: string) => ({ id, display_id: code, item_definition_id: item.id, version: 1, name, title: name })
  const path = { is_partial_early_stage: false, initial_rating_method: 'ATTACK_POTENTIAL' }
  const links: Record<string, Link[]> = {
    'damage-scenario-asset-properties': [
      { id: 'dp-1', version: 1, damage_scenario_id: 'ds-1', asset_cybersecurity_property_id: 'p-1' },
      { id: 'dp-2', version: 1, damage_scenario_id: 'ds-2', asset_cybersecurity_property_id: 'p-2' },
    ],
    'threat-damage-links': [{ id: 'td-1', threat_scenario_id: 'ts-1', damage_scenario_id: 'ds-1' }],
    'threat-attack-path-links': [{ id: 'ta-1', threat_scenario_id: 'ts-1', attack_path_id: 'ap-1' }],
    'threat-scenario-asset-properties': [{ id: 'tp-1', version: 1, threat_scenario_id: 'ts-1', asset_cybersecurity_property_id: 'p-1' }],
  }
  // As the backend: the list of the asset property links names the asset of each property.
  const assetOf: Record<string, object> = { 'p-1': { asset_id: 'as-1', asset_name: 'Firmware' }, 'p-2': { asset_id: 'as-2', asset_name: 'Bus' } }
  const listed = (route: string, stored: Link[]) =>
    route === 'damage-scenario-asset-properties' ? stored.map((link) => ({ ...link, ...assetOf[link.asset_cybersecurity_property_id] })) : stored
  let lastId = 0
  server.use(
    http.get(`${baseUrl}/api/v1/projects/${project.id}/item-definitions`, () => HttpResponse.json([item])),
    http.get(`${baseUrl}/api/v1/projects/${project.id}/item-definitions/${item.id}`, () => HttpResponse.json(item)),
    http.get(`${inItem}/assets`, () => HttpResponse.json([element('as-1', 'AS-1', 'Firmware'), element('as-2', 'AS-2', 'Bus')])),
    http.get(`${inItem}/assets/as-1/cybersecurity-properties`, () => HttpResponse.json([{ id: 'p-1', asset_id: 'as-1', version: 1, property_type: 'INTEGRITY' }])),
    http.get(`${inItem}/assets/as-2/cybersecurity-properties`, () => HttpResponse.json([{ id: 'p-2', asset_id: 'as-2', version: 1, property_type: 'AVAILABILITY' }])),
    http.get(`${inItem}/damage-scenarios`, () => HttpResponse.json([element('ds-1', 'DS-1', 'Fire'), element('ds-2', 'DS-2', 'Glare')])),
    http.get(`${inItem}/threat-scenarios`, () => HttpResponse.json([element('ts-1', 'TS-1', 'Spoofing'), element('ts-2', 'TS-2', 'Replay'), element('ts-3', 'TS-3', 'Flooding')])),
    http.get(`${inItem}/attack-paths`, () => HttpResponse.json([{ ...element('ap-1', 'AP-1', 'Inject'), ...path }])),
    http.get(`${inItem}/attack-paths/ap-1`, () => HttpResponse.json({ ...element('ap-1', 'AP-1', 'Inject'), ...path })),
    // Read by the project page, which is open unless `page` names another one.
    http.get(`${inItem}/damage-scenarios/:id/impact-ratings`, () => HttpResponse.json([])),
    http.get(`${baseUrl}/api/v1/threat-scenarios/:id/risks`, () => HttpResponse.json({ risk_values: [], attack_paths: [], feasibility: null })),
    http.get(`${baseUrl}/api/v1/threat-scenarios/:id/risk-treatment-decisions`, () => HttpResponse.json([])),
    ...Object.entries(links).flatMap(([route, stored]) => [
      http.get(`${inItem}/${route}`, () => HttpResponse.json(listed(route, stored))),
      http.post(`${inItem}/${route}`, async ({ request }) => {
        const link: Link = { ...await request.json() as Link, id: `new-${++lastId}`, version: 1 }
        // As the backend: both ends have to be elements of the item, e.g. not the item itself.
        if (Object.values(link).includes(item.id)) return HttpResponse.json({ detail: 'not found in this item definition' }, { status: 422 })
        stored.push(link)
        return HttpResponse.json(link, { status: 201 })
      }),
      http.delete(`${inItem}/${route}/:id`, ({ params }) => {
        stored.splice(stored.findIndex((link) => link.id === params.id), 1)
        return new HttpResponse(null, { status: 204 })
      }),
    ]),
  )
  const queryClient = new QueryClient({ defaultOptions: { queries: { retry: false } } })
  const api = { ...mock, ...createItemApi(createApiClient({ baseUrl }), queryClient) }
  renderApp(`/projects/${project.id}${page}`, api, mock.projects, undefined, queryClient)
  await openTree()
  /** The stored links of a route as the IDs of their other ends. */
  const ends = (route: string, key: string, of: [string, string]) => links[route].filter((link) => link[of[0]] === of[1]).map((link) => link[key])
  return {
    api,
    projectId: project.id,
    queryClient,
    assetProperties: (ds: string) => ends('damage-scenario-asset-properties', 'asset_cybersecurity_property_id', ['damage_scenario_id', ds]),
    damageScenarios: () => ends('threat-damage-links', 'damage_scenario_id', ['threat_scenario_id', 'ts-1']),
    threatScenarios: () => ends('threat-attack-path-links', 'threat_scenario_id', ['attack_path_id', 'ap-1']),
    targets: () => ends('threat-scenario-asset-properties', 'asset_cybersecurity_property_id', ['threat_scenario_id', 'ts-1']),
  }
}

const tree = () => screen.getByRole('navigation', { name: 'Project elements' })
const row = (name: RegExp) => within(tree()).getByRole('link', { name }).closest('[data-filetree-row]')!

/** The rows below the given one. */
const below = (name: RegExp) => within(row(name).parentElement!.querySelector('ul')!)

function dragOnto(source: RegExp | Element, target: RegExp) {
  fireEvent.dragStart(source instanceof Element ? source : row(source))
  fireEvent.dragEnter(row(target))
  fireEvent.dragOver(row(target))
  fireEvent.drop(row(target))
}

async function clickInToast(title: string, button: string) {
  const card = (await screen.findByText(title)).closest('[data-sonner-toast]') as HTMLElement
  fireEvent.click(within(card).getByRole('button', { name: button }))
}

/** A promise that the test resolves itself. */
function signal() {
  let resolve: () => void
  const promise = new Promise<void>((done) => { resolve = done })
  return { promise, resolve: () => resolve() }
}

describe('moving by drag and drop in the tree of a project from the backend', () => {
  it('moves a threat scenario from its damage scenario and restores the link and the targets on undo', async () => {
    const { damageScenarios, targets } = await setup()

    dragOnto(/^TS-1 /, /^DS-2 /)
    await clickInToast('Threat scenario TS-1 also linked to Damage scenario DS-2', 'Move')
    const moved = 'Threat scenario TS-1 moved from Damage scenario DS-1 to Damage scenario DS-2'
    await screen.findByText(moved)
    expect(damageScenarios()).toEqual(['ds-2'])
    expect(targets()).toEqual([])

    await clickInToast(moved, 'Undo')
    await screen.findByText('Undone, the links are as before.')
    expect(damageScenarios()).toEqual(['ds-1'])
    expect(targets()).toEqual(['p-1'])
  })

  it('moves a damage scenario from its asset and restores the targets of its threat scenario on undo', async () => {
    const { assetProperties, targets } = await setup()

    dragOnto(/^DS-1 /, /^AS-2 /)
    await clickInToast('Damage scenario DS-1 also linked to Asset AS-2', 'Move')
    const moved = 'Damage scenario DS-1 moved from Asset AS-1 to Asset AS-2'
    await screen.findByText(moved)
    expect(assetProperties('ds-1')).toEqual(['p-2'])
    expect(targets()).toEqual([])

    await clickInToast(moved, 'Undo')
    await screen.findByText('Undone, the links are as before.')
    expect(assetProperties('ds-1')).toEqual(['p-1'])
    expect(targets()).toEqual(['p-1'])
  })

  it('moves an attack path from its threat scenario', async () => {
    const { threatScenarios } = await setup()

    dragOnto(/^AP-1 /, /^TS-2 /)
    await clickInToast('Attack path AP-1 also linked to Threat scenario TS-2', 'Move')
    await screen.findByText('Attack path AP-1 moved from Threat scenario TS-1 to Threat scenario TS-2')
    expect(threatScenarios()).toEqual(['ts-2'])
  })

  it('shows a link saved while the tree was still loading', async () => {
    const { api, projectId, queryClient } = await setup()
    // The running load has read the links already and only waits for the attack paths.
    const reached = signal()
    const held = signal()
    server.use(http.get(`${baseUrl}/api/v1/item-definitions/item-1/attack-paths`, async () => { reached.resolve(); await held.promise; return undefined }, { once: true }))
    void queryClient.invalidateQueries({ queryKey: ['projects', projectId] })
    await reached.promise

    dragOnto(/^TS-1 /, /^DS-2 /)
    await screen.findByText('Threat scenario TS-1 also linked to Damage scenario DS-2')
    held.resolve()

    const assets = await api.content.children(projectId, 'item-1')
    expect(assets.map((asset) => asset.children?.[0]?.children?.map((threat) => threat.id))).toEqual([['ts-1'], ['ts-1']])
    await waitFor(() => {
      openBranches()
      expect(below(/^DS-2 /).getByRole('link', { name: /^TS-1 / })).toBeInTheDocument()
    })
  })

  it('confirms a link on the project page without waiting for its analysis', async () => {
    const { damageScenarios } = await setup()
    await within(screen.getByRole('main')).findByRole('region', { name: 'Coverage' })
    // Only the analysis of the project page reads the risks; from here on it never finishes.
    const reached = signal()
    server.use(http.get(`${baseUrl}/api/v1/threat-scenarios/:id/risks`, () => { reached.resolve(); return new Promise<never>(() => {}) }))

    dragOnto(/^TS-1 /, /^DS-2 /)
    await reached.promise
    await screen.findByText('Threat scenario TS-1 also linked to Damage scenario DS-2')
    expect(damageScenarios()).toEqual(['ds-1', 'ds-2'])
  })

  it('offers no parent that is already linked as a target', async () => {
    await setup()
    fireEvent.dragStart(row(/^AP-1 /))
    expect(row(/^TS-1 /)).not.toHaveAttribute('data-drop', 'target')
    expect(row(/^TS-2 /)).toHaveAttribute('data-drop', 'target')
  })

  it('moves an element with several parents from the one it was dragged from', async () => {
    const { threatScenarios } = await setup()
    dragOnto(/^AP-1 /, /^TS-2 /)
    await screen.findByText('Attack path AP-1 also linked to Threat scenario TS-2')
    await waitFor(() => {
      openBranches()
      expect(within(tree()).getAllByRole('link', { name: /^AP-1 / })).toHaveLength(2)
    })

    dragOnto(below(/^TS-2 /).getByRole('link', { name: /^AP-1 / }).closest('[data-filetree-row]')!, /^TS-3 /)
    await clickInToast('Attack path AP-1 also linked to Threat scenario TS-3', 'Move')
    await screen.findByText('Attack path AP-1 moved from Threat scenario TS-2 to Threat scenario TS-3')
    expect(threatScenarios()).toEqual(['ts-1', 'ts-3'])
  })
})

describe('deleting from the tree of a project from the backend', () => {
  it('deletes a damage scenario in its item, also when the open page names another one, and unassigns what was below it', async () => {
    // The open page names an item that does not exist; the request has to use the item of the dragged element.
    const { targets } = await setup('/attack-paths/ap-1?itemId=other')
    const sent: (string | null)[] = []
    server.use(
      http.get(`${baseUrl}/api/v1/item-definitions/item-1/damage-scenarios/ds-1`, () =>
        HttpResponse.json({ id: 'ds-1', display_id: 'DS-1', item_definition_id: 'item-1', version: 7, title: 'Fire' })),
      http.delete(`${baseUrl}/api/v1/item-definitions/item-1/damage-scenarios/ds-1`, ({ request }) => {
        sent.push(request.headers.get('If-Match'))
        // As the backend: the links go with the damage scenario.
        server.use(
          http.get(`${baseUrl}/api/v1/item-definitions/item-1/damage-scenarios`, () => HttpResponse.json([])),
          http.get(`${baseUrl}/api/v1/item-definitions/item-1/damage-scenario-asset-properties`, () => HttpResponse.json([])),
          http.get(`${baseUrl}/api/v1/item-definitions/item-1/threat-damage-links`, () => HttpResponse.json([])),
        )
        return new HttpResponse(null, { status: 204 })
      }),
    )

    fireEvent.dragStart(row(/^DS-1 /))
    fireEvent.drop(screen.getByText('Delete'))
    const confirm = await screen.findByRole('button', { name: 'Delete damage scenario' })
    expect(screen.getByRole('alertdialog')).not.toHaveTextContent('parent elements')
    await waitFor(() => expect(confirm).toBeEnabled())
    fireEvent.click(confirm)

    await waitFor(() => expect(within(tree()).queryByRole('link', { name: /^DS-1 / })).not.toBeInTheDocument())
    expect(sent).toEqual(['"7"'])
    expect(targets()).toEqual([])
    expect(within(tree()).getByRole('link', { name: /^TS-1 / })).toBeInTheDocument()
    expect(row(/^AS-1 /).parentElement!.querySelector('ul')).toBeNull()
  })

  it('says that an element with several parents is deleted below all of them', async () => {
    await setup()
    dragOnto(/^AP-1 /, /^TS-2 /)
    await waitFor(() => {
      openBranches()
      expect(within(tree()).getAllByRole('link', { name: /^AP-1 / })).toHaveLength(2)
    })

    fireEvent.dragStart(below(/^TS-2 /).getByRole('link', { name: /^AP-1 / }).closest('[data-filetree-row]')!)
    fireEvent.drop(screen.getByText('Delete'))
    expect(await screen.findByRole('alertdialog')).toHaveTextContent('It is linked to 2 parent elements and is deleted below all of them.')
  })
})

describe('the hierarchy of a project from the backend', () => {
  it('nests the elements below their parents and shows the whole path in the breadcrumbs', async () => {
    await setup('/attack-paths/ap-1')

    expect(below(/^AS-1 /).getAllByRole('link').map((link) => link.textContent)).toEqual(['DS-1 Fire, Damage scenario', 'TS-1 Spoofing, Threat scenario', 'AP-1 Inject, Attack path'])
    const breadcrumbs = await screen.findByRole('navigation', { name: 'Breadcrumbs' })
    await waitFor(() => expect(within(breadcrumbs).getAllByRole('link').map((link) => link.textContent)).toEqual(
      expect.arrayContaining([expect.stringContaining('AS-1'), expect.stringContaining('DS-1'), expect.stringContaining('TS-1')]),
    ))
  })
})
