import { screen, within } from '@testing-library/react'
import { describe, expect, it } from 'vitest'
import type { EntityType } from './api/models/tree'
import { ENTITY_TYPES } from './features/workspace/entities'
import { renderApp as renderAt } from './test/renderApp'

const project = '/projects/headlamp'

describe('routing', () => {
  it('redirects / to the project list', async () => {
    renderAt('/')

    expect(screen.getByRole('heading', { name: 'Projects' })).toBeInTheDocument()
    expect(await screen.findByRole('link', { name: /headlamp system \(example\)/i })).toHaveAttribute('href', project)
  })

  it('shows the workspace with the element tree', async () => {
    renderAt(project)

    const tree = screen.getByRole('navigation', { name: 'Project elements' })
    expect(await within(tree).findByRole('link', { name: 'Headlamp system' })).toHaveAttribute(
      'href',
      `${project}/items/i-01`,
    )
    expect(within(tree).getByRole('link', { name: 'AP-2 Malicious device on the OBD-II connector' })).toHaveAttribute('href', `${project}/attack-paths/ap-02`)
  })

  it('shows the item definition diagram on the item route', async () => {
    renderAt(`${project}/items/i-01`)

    expect(await screen.findByRole('heading', { name: 'Headlamp system' })).toBeInTheDocument()
    expect(await screen.findByText('Gateway ECU')).toBeInTheDocument()
    expect(screen.getByText('Item boundary: Headlamp system')).toBeInTheDocument()
  })

  it.each(
    (Object.keys(ENTITY_TYPES) as EntityType[]).flatMap((type) =>
      ENTITY_TYPES[type].tabs.filter((t) => t.path).map((t) => [type, t.path, t.label] as const),
    ),
  )('routes %s tab "%s"', async (type, path, label) => {
    // Every element page loads the element from the API, so it needs an existing one.
    const ids: Record<EntityType, string> = { items: 'i-01', assets: 'a-01', 'damage-scenarios': 'ds-01', 'threat-scenarios': 'ts-01', 'attack-paths': 'ap-01' }
    renderAt(`${project}/${type}/${ids[type]}/${path}`)

    const labels = { items: 'Item', assets: 'Asset', 'damage-scenarios': 'Damage Scenario', 'threat-scenarios': 'Threat Scenario', 'attack-paths': 'Attack Path' }
    const tabs = await screen.findByRole('navigation', { name: `${labels[type]} tabs` })
    expect(within(tabs).getByRole('link', { name: new RegExp(`^${label}`) })).toHaveAttribute('aria-current', 'page')
  })

  it('shows documentation for the scenario, then the focused field', async () => {
    const { user } = renderAt(`${project}/damage-scenarios/ds-01`)
    const harm = await screen.findByRole('textbox', { name: 'Harm To Road User' })
    await user.click(screen.getByRole('tab', { name: 'Guidance' }))
    expect(screen.getByRole('heading', { name: 'Describe the damage scenario' })).toBeVisible()
    await user.click(harm)
    expect(screen.getByRole('heading', { name: 'Describe harm to a road user' })).toBeVisible()
    await user.click(screen.getByRole('tab', { name: 'Guidance' }))
    expect(screen.getByText(/pedestrian too late to stop/)).toBeVisible()
    await user.click(within(screen.getByRole('navigation', { name: 'Project elements' })).getByRole('link', { name: 'Headlamp system' }))
    expect(screen.getByText('No guidance available yet.')).toBeVisible()
  })

  it('switches between tabs', async () => {
    const { user } = renderAt(`${project}/threat-scenarios/ts-01`)

    await user.click(await screen.findByRole('link', { name: 'Treatment' }))

    expect(screen.getByText('Treatment: not implemented yet')).toBeInTheDocument()
  })

  it('shows the graph view with ?view=graph and keeps it in the tree links', async () => {
    renderAt(`${project}/damage-scenarios/ds-01?view=graph`)

    expect(await screen.findByRole('heading', { name: 'Headlamp turns off while driving at night, Damage Scenario DS-1' })).toBeInTheDocument()
    expect(await screen.findByRole('region', { name: 'Relation graph' })).toBeInTheDocument()
    expect(screen.queryByRole('navigation', { name: 'Damage Scenario tabs' })).not.toBeInTheDocument()
    const tree = screen.getByRole('navigation', { name: 'Project elements' })
    expect(within(tree).getByRole('link', { name: 'AS-1 Headlamp on/off command' })).toHaveAttribute('href', `${project}/assets/a-01?view=graph`)
  })

  it('toggles the graph view with the header switch', async () => {
    const { user } = renderAt(`${project}/damage-scenarios/ds-01`)

    await user.click(screen.getByRole('switch', { name: 'Graph' }))
    expect(await screen.findByRole('region', { name: 'Relation graph' })).toBeInTheDocument()

    await user.click(screen.getByRole('switch', { name: 'Graph' }))
    expect(screen.getByRole('navigation', { name: 'Damage Scenario tabs' })).toBeInTheDocument()
  })

  it('routes the project settings sections', async () => {
    const { user } = renderAt(`${project}/settings`)

    expect(screen.getByRole('heading', { name: 'Settings', level: 2 })).toBeInTheDocument()
    expect(screen.getByRole('link', { name: 'Settings' })).toHaveAttribute('aria-current', 'page')
    expect(screen.getByRole('link', { name: 'Projects' })).toHaveAttribute('href', '/projects')
    expect(await screen.findByRole('heading', { name: 'General', level: 1 })).toBeInTheDocument()
    await user.click(screen.getByRole('link', { name: 'Members' }))

    expect(screen.getByRole('link', { name: 'Members' })).toHaveAttribute('aria-current', 'page')
    expect(screen.getByRole('heading', { name: 'Members', level: 1 })).toBeInTheDocument()
    expect(screen.getByRole('link', { name: '← Back' })).toHaveAttribute('href', project)
  })

  it.each([
    '/does-not-exist',
    '/projects/unknown',
    '/projects/unknown/settings',
    `${project}/items/i-01/unknown-tab`,
    '/item-definition',
  ])(
    'shows the not found page for %s',
    async (path) => {
      renderAt(path)

      expect(await screen.findByRole('heading', { name: 'Page not found' })).toBeInTheDocument()
    },
  )
})
