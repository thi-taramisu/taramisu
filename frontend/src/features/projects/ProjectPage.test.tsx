import { screen, within } from '@testing-library/react'
import { describe, expect, it } from 'vitest'
import { renderApp } from '../../test/renderApp'

const project = '/projects/headlamp'
const name = 'Headlamp System'
const tree = () => within(screen.getByRole('navigation', { name: 'Project elements' }))
const tabs = () => within(screen.getByRole('navigation', { name: 'Project tabs' }))
const steps = () => within(screen.getByRole('navigation', { name: 'Breadcrumbs' })).getAllByRole('listitem').map((step) => step.textContent)

describe('project page', () => {
  it('is selected with its coverage when a project is opened', async () => {
    const { user } = renderApp('/projects')
    await user.click(await within(screen.getByRole('main')).findByRole('link', { name }))

    expect(await screen.findByRole('heading', { name, level: 1 })).toBeInTheDocument()
    expect(screen.getByTestId('location')).toHaveTextContent(/^\/projects\/headlamp$/)
    expect(await tree().findByRole('link', { name: `${name}, Project` })).toHaveAttribute('aria-current', 'page')
    expect(tree().getByRole('link', { name: 'IT-1 Headlamp system, Item' })).not.toHaveAttribute('aria-current')
    expect(tabs().getByRole('link', { name: 'Coverage' })).toHaveAttribute('aria-current', 'page')
    expect(steps()).toEqual([name])
    expect(await screen.findByRole('region', { name: 'Coverage' })).toBeInTheDocument()
  })

  it('switches between its subpages and stays selected in the tree', async () => {
    const { user } = renderApp(project)
    await screen.findByRole('heading', { name, level: 1 })

    await user.click(tabs().getByRole('link', { name: 'Risk Overview' }))
    expect(screen.getByTestId('location')).toHaveTextContent(`${project}/risk-overview`)
    expect(tabs().getByRole('link', { name: 'Risk Overview' })).toHaveAttribute('aria-current', 'page')
    expect(tabs().getByRole('link', { name: 'Coverage' })).not.toHaveAttribute('aria-current')
    expect(steps()).toEqual([name])
    expect(await tree().findByRole('link', { name: `${name}, Project` })).toHaveAttribute('aria-current', 'page')

    await user.click(tabs().getByRole('link', { name: 'Coverage' }))
    expect(screen.getByTestId('location')).toHaveTextContent(/^\/projects\/headlamp$/)
    expect(steps()).toEqual([name])
  })

  it.each(['', '/risk-overview'])('offers to define the first item in an empty project (%s)', async (tab) => {
    const { user } = renderApp(`/projects/battery-security${tab}`)
    await user.click(await screen.findByRole('button', { name: 'Define the first item' }))

    const dialog = within(await screen.findByRole('dialog', { name: 'New item' }))
    await user.type(dialog.getByLabelText(/Name/), 'Battery ECU')
    await user.click(dialog.getByRole('button', { name: 'Create & open' }))
    expect(await screen.findByRole('heading', { name: /^Battery ECU, Item IT-\d+$/ })).toBeInTheDocument()
    expect(screen.queryByRole('dialog')).not.toBeInTheDocument()
  })

  it('is reached from an element through the breadcrumbs', async () => {
    const { user } = renderApp(`${project}/items/i-01`)
    await screen.findByRole('heading', { name: 'Headlamp system, Item IT-1' })

    await user.click(await within(screen.getByRole('navigation', { name: 'Breadcrumbs' })).findByRole('link', { name }))
    expect(screen.getByRole('heading', { name, level: 1 })).toBeInTheDocument()
    expect(tree().getByRole('link', { name: `${name}, Project` })).toHaveAttribute('aria-current', 'page')
  })
})
