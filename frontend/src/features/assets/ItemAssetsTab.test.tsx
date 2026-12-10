import { screen, within } from '@testing-library/react'
import { describe, expect, it } from 'vitest'
import { renderApp } from '../../test/renderApp'

const renderAssets = () => renderApp('/projects/headlamp/items/i-01/assets')

describe('ItemAssetsTab', () => {
  it('shows the asset links and preserves the component, properties, scenario counts and risk', async () => {
    renderAssets()

    const section = within(await screen.findByRole('region', { name: 'Assets' }))
    const row = (await section.findByRole('link', { name: 'Headlamp on/off command' })).closest('li')!
    expect(within(row).getByText('Body control ECU')).toBeInTheDocument()
    expect(within(row).getByLabelText('Properties I, A')).toBeInTheDocument()
    expect(row).toHaveTextContent(/Damage\s*1/)
    expect(row).toHaveTextContent(/Threats\s*1/)
    expect(row).toHaveTextContent(/Max related\s*4/)
    expect(section.getByRole('link', { name: 'Camera image data' })).toHaveAttribute(
      'href',
      '/projects/headlamp/assets/a-03',
    )
  })

  it('adds assets to this item with "Create & add another" and keeps the relations list up to date', async () => {
    const { user, api } = renderAssets()

    await user.click(await screen.findByRole('button', { name: 'Add Asset' }))
    const dialog = screen.getByRole('dialog', { name: 'New Asset' })
    // The tab belongs to one item, so the item cannot be changed here.
    expect(within(dialog).getByLabelText('Item')).toBeDisabled()
    await user.type(within(dialog).getByLabelText(/Name/), 'LED driver config')
    await user.click(within(dialog).getByRole('checkbox', { name: 'Integrity' }))
    await user.click(within(dialog).getByRole('button', { name: 'Create & add another' }))

    expect(await within(dialog).findByText('AS-5 LED driver config created.')).toBeInTheDocument()
    expect(within(dialog).getByLabelText(/Name/)).toHaveDisplayValue('')
    expect(within(dialog).getByRole('checkbox', { name: 'Integrity' })).not.toBeChecked()
    await user.click(within(dialog).getByRole('button', { name: 'Cancel' }))
    expect(screen.getByRole('button', { name: 'Add Asset' })).toHaveFocus()
    const section = within(screen.getByRole('region', { name: 'Assets' }))
    const row = (await section.findByRole('link', { name: 'LED driver config' })).closest('li')!
    expect(within(row).getByText('AS-5')).toBeInTheDocument()
    expect(within(row).getByLabelText('Properties I')).toBeInTheDocument()
    expect(screen.getByRole('link', { name: 'Assets (5)' })).toBeInTheDocument()
    expect(within(screen.getByRole('navigation', { name: 'Project elements' })).getByRole('link', { name: 'AS-5 LED driver config' })).toBeInTheDocument()
    expect(await api.content.assets('headlamp', 'i-01')).toHaveLength(5)
  })
})
