import { screen, waitFor, within } from '@testing-library/react'
import { describe, expect, it } from 'vitest'
import type { EntityType } from './api/models/tree'
import { ENTITY_TYPES } from './features/workspace/entities'
import { renderApp as renderAt } from './test/renderApp'

const project = '/projects/headlamp'

describe('routing', () => {
  it('redirects / to the project list', async () => {
    renderAt('/')

    expect(screen.getByRole('heading', { name: 'All projects' })).toBeInTheDocument()
    expect(await within(screen.getByRole('main')).findByRole('link', { name: 'Headlamp System' })).toHaveAttribute('href', project)
  })

  it('shows the workspace with the element tree', async () => {
    renderAt(project)

    const tree = screen.getByRole('navigation', { name: 'Project elements' })
    expect(await within(tree).findByRole('link', { name: 'Headlamp system' })).toHaveAttribute(
      'href',
      `${project}/items/i-01`,
    )
    expect(within(tree).getByRole('link', { name: 'AP-2 Malicious device on the OBD-II connector' })).toHaveAttribute('href', `${project}/attack-paths/ap-02`)
    expect(screen.getByText('Select an element in the tree')).toBeVisible()
  })

  it('describes the element types when opening the New menu with the keyboard', async () => {
    const { user } = renderAt(project)
    const trigger = await screen.findByRole('button', { name: 'New' })
    await waitFor(() => expect(trigger).toBeEnabled())
    trigger.focus()
    await user.keyboard('{ArrowDown}')
    const item = await screen.findByRole('menuitem', { name: 'Item' })
    expect(item).toHaveFocus()
    expect(item.querySelector('[aria-hidden=true] svg')).toBeInTheDocument()
    expect(item).toHaveAccessibleDescription('Components that implement a function at vehicle level.')

    await user.keyboard('{ArrowDown}')
    const asset = screen.getByRole('menuitem', { name: 'Asset' })
    expect(asset).toHaveFocus()
    expect(asset).toHaveAccessibleDescription('Object of value with cybersecurity properties to protect.')
    await user.keyboard('{Enter}')
    expect(await screen.findByRole('dialog', { name: 'New asset' })).toBeVisible()
  })

  it('offers to define the first item in an empty project', async () => {
    const { user } = renderAt('/projects/battery-security')
    await user.click(await screen.findByRole('button', { name: 'Define the first item' }))
    expect(await screen.findByRole('dialog', { name: 'New item' })).toBeVisible()
  })

  it('shows the item definition form on the item route', async () => {
    renderAt(`${project}/items/i-01`)

    expect(await screen.findByRole('heading', { name: 'Headlamp system' })).toBeInTheDocument()
    expect((screen.getByRole('textbox', { name: /boundary/i }) as HTMLTextAreaElement).value).toContain('Headlamp system')
  })

  it.each(
    (Object.keys(ENTITY_TYPES) as EntityType[]).flatMap((type) =>
      ENTITY_TYPES[type].tabs.filter((t) => t.path).map((t) => [type, t.path, t.label] as const),
    ),
  )('routes %s tab "%s"', async (type, path, label) => {
    // Every element page loads the element from the API, so it needs an existing one.
    const ids: Record<EntityType, string> = { items: 'i-01', assets: 'a-01', 'damage-scenarios': 'ds-01', 'threat-scenarios': 'ts-01', 'attack-paths': 'ap-01' }
    renderAt(`${project}/${type}/${ids[type]}/${path}`)

    const labels = { items: 'Item', assets: 'Asset', 'damage-scenarios': 'Damage scenario', 'threat-scenarios': 'Threat scenario', 'attack-paths': 'Attack path' }
    const tabs = await screen.findByRole('navigation', { name: `${labels[type]} tabs` })
    expect(within(tabs).getByRole('link', { name: new RegExp(`^${label}`) })).toHaveAttribute('aria-current', 'page')
  })

  it('switches between tabs', async () => {
    const { user } = renderAt(`${project}/threat-scenarios/ts-01`)

    await user.click(await screen.findByRole('link', { name: 'Treatment' }))

    expect(screen.getByText('Treatment: not implemented yet')).toBeInTheDocument()
  })

  it('shows the graph view with ?view=graph and keeps it in the tree links', async () => {
    renderAt(`${project}/damage-scenarios/ds-01?view=graph`)

    expect(await screen.findByRole('heading', { name: 'Headlamp turns off while driving at night, Damage scenario DS-1' })).toBeInTheDocument()
    expect(await screen.findByRole('region', { name: 'Relation graph' })).toBeInTheDocument()
    expect(screen.queryByRole('navigation', { name: 'Damage scenario tabs' })).not.toBeInTheDocument()
    const tree = screen.getByRole('navigation', { name: 'Project elements' })
    expect(within(tree).getByRole('link', { name: 'AS-1 Headlamp on/off command' })).toHaveAttribute('href', `${project}/assets/a-01?view=graph`)
  })

  it('toggles the graph view with the view switch', async () => {
    const { user } = renderAt(`${project}/damage-scenarios/ds-01`)

    await user.click(await screen.findByRole('button', { name: 'Graph' }))
    expect(await screen.findByRole('region', { name: 'Relation graph' })).toBeInTheDocument()

    await user.click(screen.getByRole('button', { name: 'Details' }))
    expect(screen.getByRole('navigation', { name: 'Damage scenario tabs' })).toBeInTheDocument()
  })

  it('routes the project settings sections', async () => {
    const { user } = renderAt(`${project}/settings`)

    expect(screen.getByRole('heading', { name: 'Settings', level: 2 })).toBeInTheDocument()
    expect(screen.getByRole('link', { name: 'General' })).toHaveAttribute('aria-current', 'page')
    expect(screen.getByRole('link', { name: 'Projects' })).toHaveAttribute('href', '/projects')
    expect(await screen.findByRole('heading', { name: 'General', level: 1 })).toBeInTheDocument()
    await user.click(screen.getByRole('link', { name: 'Members' }))

    expect(screen.getByRole('link', { name: 'Members' })).toHaveAttribute('aria-current', 'page')
    expect(screen.getByRole('heading', { name: 'Members', level: 1 })).toBeInTheDocument()
    expect(within(screen.getByRole('banner')).getByRole('link', { name: 'Headlamp System' })).toHaveAttribute('href', project)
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
