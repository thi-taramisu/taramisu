import { screen, within } from '@testing-library/react'
import { describe, expect, it } from 'vitest'
import { createMockItemApi } from '../../api/mocks/mockItemApi'
import { renderApp } from '../../test/renderApp'

const project = '/projects/headlamp'
const name = 'Headlamp System'
const tree = () => within(screen.getByRole('navigation', { name: 'Project elements' }))
const tabs = () => within(screen.getByRole('navigation', { name: 'Project tabs' }))
const steps = () => within(screen.getByRole('navigation', { name: 'Breadcrumbs' })).getAllByRole('listitem').map((step) => step.textContent)

describe('project page', () => {
  it('is selected with its coverage when a project is opened', async () => {
    const { user } = renderApp('/projects')
    await user.click(await screen.findByRole('link', { name: `${name} (example)` }))

    expect(await screen.findByRole('heading', { name, level: 1 })).toBeInTheDocument()
    expect(screen.getByTestId('location')).toHaveTextContent(/^\/projects\/headlamp$/)
    expect(await tree().findByRole('link', { name })).toHaveAttribute('aria-current', 'page')
    expect(tree().getByRole('link', { name: 'Headlamp system' })).not.toHaveAttribute('aria-current')
    expect(tabs().getByRole('link', { name: 'Coverage' })).toHaveAttribute('aria-current', 'page')
    expect(steps()).toEqual([name, '/Coverage'])
    expect(screen.getByText('Coverage: not implemented yet')).toBeInTheDocument()
  })

  it('switches between its subpages and stays selected in the tree', async () => {
    const { user } = renderApp(project)
    await screen.findByRole('heading', { name, level: 1 })

    await user.click(tabs().getByRole('link', { name: 'Risk Overview' }))
    expect(screen.getByTestId('location')).toHaveTextContent(`${project}/risk-overview`)
    expect(tabs().getByRole('link', { name: 'Risk Overview' })).toHaveAttribute('aria-current', 'page')
    expect(tabs().getByRole('link', { name: 'Coverage' })).not.toHaveAttribute('aria-current')
    expect(steps()).toEqual([name, '/Risk Overview'])
    expect(await tree().findByRole('link', { name })).toHaveAttribute('aria-current', 'page')

    await user.click(tabs().getByRole('link', { name: 'Coverage' }))
    expect(screen.getByTestId('location')).toHaveTextContent(/^\/projects\/headlamp$/)
    expect(steps()).toEqual([name, '/Coverage'])
  })

  it('is reached from an element through the breadcrumbs', async () => {
    const { user } = renderApp(`${project}/items/i-01`)
    await screen.findByRole('heading', { name: 'Headlamp system' })

    await user.click(await within(screen.getByRole('navigation', { name: 'Breadcrumbs' })).findByRole('link', { name }))
    expect(screen.getByRole('heading', { name, level: 1 })).toBeInTheDocument()
    expect(tree().getByRole('link', { name })).toHaveAttribute('aria-current', 'page')
  })
})

describe('risk overview', () => {
  it('shows one risk table per item, grouped by asset, and an empty state for items without risks', async () => {
    const api = createMockItemApi()
    const extra = await api.items.create('headlamp', { name: 'Extra item', scope_type: 'ITEM' })
    renderApp(`${project}/risk-overview`, api)

    const table = await screen.findByRole('table', { name: 'Headlamp system' })
    expect(screen.getAllByRole('table')).toHaveLength(1)
    expect(within(table).getByRole('rowheader', { name: /AS-1 Headlamp on\/off command/ })).toBeInTheDocument()
    expect(within(table).getAllByRole('link', { name: /TS-1 Spoofed headlamp command/ })[0]).toHaveAttribute('href', `${project}/threat-scenarios/ts-01`)
    expect(within(table).getAllByText('Risk 4').length).toBeGreaterThan(0)

    const heading = screen.getByRole('heading', { name: /Extra item/, level: 2 })
    expect(within(heading).getByRole('link')).toHaveAttribute('href', `${project}/items/${extra.id}`)
    expect(await within(heading.closest('section')!).findByText(/No risks yet/)).toBeInTheDocument()
  })

  it('shows an error only for the item whose risks cannot be loaded', async () => {
    const api = createMockItemApi()
    const extra = await api.items.create('headlamp', { name: 'Extra item', scope_type: 'ITEM' })
    const risks = api.content.risks
    api.content.risks = (projectId, itemId) => itemId === extra.id ? Promise.reject(new Error('network')) : risks(projectId, itemId)
    renderApp(`${project}/risk-overview`, api)

    expect(await screen.findByRole('alert')).toHaveTextContent('The risks could not be loaded.')
    expect(await screen.findByRole('table', { name: 'Headlamp system' })).toBeInTheDocument()
  })

  it('says so when the project has no items', async () => {
    const api = createMockItemApi()
    api.items.list = () => Promise.resolve([])
    renderApp(`${project}/risk-overview`, api)

    expect(await within(screen.getByRole('main')).findByText('No project elements yet.')).toBeInTheDocument()
  })

  it('stays a placeholder in projects without threat scenarios', async () => {
    renderApp('/projects/battery-security/risk-overview')

    expect(await screen.findByText('Risk Overview: not implemented yet')).toBeInTheDocument()
  })
})
