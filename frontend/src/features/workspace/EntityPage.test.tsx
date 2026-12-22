import { screen, within } from '@testing-library/react'
import { describe, expect, it } from 'vitest'
import { openTree } from '../../test/openTree'
import { renderApp } from '../../test/renderApp'

const project = '/projects/headlamp'

describe('element header', () => {
  it('shows the ID of tree elements in the same place and format, and updates it on switching', async () => {
    const { user } = renderApp(`${project}/assets/a-01`)

    await screen.findByRole('heading', { name: 'Headlamp on/off command, Asset AS-1' })
    expect(screen.getByText('Asset AS-1')).toBeInTheDocument()

    const tree = screen.getByRole('navigation', { name: 'Project elements' })
    await user.click(within(tree).getByRole('link', { name: 'AS-2 Body control ECU firmware, Asset' }))
    await screen.findByRole('heading', { name: 'Body control ECU firmware, Asset AS-2' })
    expect(screen.getByText('Asset AS-2')).toBeInTheDocument()
    expect(screen.queryByText('Asset AS-1')).not.toBeInTheDocument()

    await openTree()
    await user.click(within(tree).getByRole('link', { name: 'TS-1 Spoofed headlamp command on the CAN bus, Threat scenario' }))
    await screen.findByRole('heading', { name: 'Spoofed headlamp command on the CAN bus, Threat scenario TS-1' })
    expect(screen.getByText('Threat scenario TS-1')).toBeInTheDocument()
    expect(screen.queryByText('Asset AS-2')).not.toBeInTheDocument()
  })

  it('uses the item display ID in the heading and tree', async () => {
    renderApp(`${project}/items/i-01`)

    await screen.findByRole('heading', { name: 'Headlamp system, Item IT-1' })
    expect(screen.getByText('Item IT-1')).toBeInTheDocument()
    const tree = screen.getByRole('navigation', { name: 'Project elements' })
    const link = await within(tree).findByRole('link', { name: 'IT-1 Headlamp system, Item' })
    expect(within(link).getByText('IT-1')).not.toHaveClass('sr-only')
  })
})
