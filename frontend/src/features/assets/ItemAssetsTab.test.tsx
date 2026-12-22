import { act, screen, within } from '@testing-library/react'
import { describe, expect, it } from 'vitest'
import { createMockItemApi } from '@/test/mocks/mockItemApi'
import { deferred } from '../../test/deferred'
import { openTree } from '../../test/openTree'
import { renderApp } from '../../test/renderApp'

const renderAssets = (api = createMockItemApi()) => renderApp('/projects/headlamp/items/i-01/assets', api)

describe('ItemAssetsTab', () => {
  it('shows the asset links and preserves the component, properties, scenario counts and risk', async () => {
    renderAssets()

    const section = within(await screen.findByRole('region', { name: 'Assets' }))
    const row = (await section.findByRole('link', { name: 'Headlamp on/off command' })).closest('li')!
    expect(within(row).getByText('Body control ECU')).toBeInTheDocument()
    expect(within(row).getByLabelText('Properties I, A')).toBeInTheDocument()
    expect(row).toHaveTextContent(/Damage scenarios\s*1/)
    expect(row).toHaveTextContent(/Threat scenarios\s*1/)
    expect(row).toHaveTextContent(/Highest risk\s*4/)
    expect(section.getByRole('link', { name: 'Camera image data' })).toHaveAttribute(
      'href',
      '/projects/headlamp/assets/a-03',
    )
  })

  it('adds assets to this item with "Create & add another" and keeps the relations list up to date', async () => {
    const { user, api } = renderAssets()

    await user.click(await screen.findByRole('button', { name: 'Add asset' }))
    const dialog = screen.getByRole('dialog', { name: 'New asset' })
    // The tab belongs to one item, so the item cannot be changed here.
    expect(within(dialog).getByLabelText('Item')).toBeDisabled()
    await user.type(within(dialog).getByLabelText(/Name/), 'LED driver config')
    await user.click(within(dialog).getByRole('checkbox', { name: 'Integrity' }))
    await user.click(within(dialog).getByRole('button', { name: 'Create & add another' }))

    expect(await within(dialog).findByText('AS-5 LED driver config created.')).toBeInTheDocument()
    expect(within(dialog).getByLabelText(/Name/)).toHaveDisplayValue('')
    expect(within(dialog).getByRole('checkbox', { name: 'Integrity' })).not.toBeChecked()
    await user.click(within(dialog).getByRole('button', { name: 'Cancel' }))
    expect(screen.getByRole('button', { name: 'Add asset' })).toHaveFocus()
    const section = within(screen.getByRole('region', { name: 'Assets' }))
    const row = (await section.findByRole('link', { name: 'LED driver config' })).closest('li')!
    expect(within(row).getByText('AS-5')).toBeInTheDocument()
    expect(within(row).getByLabelText('Properties I')).toBeInTheDocument()
    expect(screen.getByRole('link', { name: 'Assets 5' })).toBeInTheDocument()
    await openTree()
    expect(within(screen.getByRole('navigation', { name: 'Project elements' })).getByRole('link', { name: 'AS-5 LED driver config, Asset' })).toBeInTheDocument()
    expect(await api.content.assets('headlamp', 'i-01')).toHaveLength(5)
  })
  it('only shows the empty state when the asset list finishes loading', async () => {
    const api = createMockItemApi()
    const load = deferred()
    api.content.assets = async () => {
      await load.promise
      return []
    }
    renderAssets(api)

    expect(await screen.findByText('Loading relations…')).toBeInTheDocument()
    expect(screen.queryByText('No assets yet.')).not.toBeInTheDocument()
    await act(async () => load.release())
    expect(await screen.findByText('No assets yet.')).toBeInTheDocument()
  })

  it('shows a load error instead of an empty asset list', async () => {
    const api = createMockItemApi()
    api.content.assets = async () => { throw new Error('offline') }
    renderAssets(api)

    expect(await screen.findByRole('alert')).toHaveTextContent('The relations could not be loaded.')
    expect(screen.queryByText('No assets yet.')).not.toBeInTheDocument()
  })

  it('keeps the previous assets visible when a background refresh fails', async () => {
    const api = createMockItemApi()
    const { queryClient } = renderAssets(api)
    const assets = within(await screen.findByRole('region', { name: 'Assets' }))

    api.content.assets = async () => { throw new Error('offline') }
    await act(async () => {
      await queryClient.invalidateQueries({ queryKey: ['projects', 'headlamp', 'items', 'i-01', 'assets'] })
    })

    expect(await screen.findByRole('alert')).toHaveTextContent('The relations could not be refreshed.')
    expect(assets.getByRole('link', { name: 'Headlamp on/off command' })).toBeVisible()
  })
})
