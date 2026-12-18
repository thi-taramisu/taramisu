import { screen } from '@testing-library/react'
import { expect, it } from 'vitest'
import { createMockItemApi } from '../../api/mocks/mockItemApi'
import { renderApp } from '../../test/renderApp'

const path = '/projects/headlamp/attack-paths/ap-03'

it('takes viewers to the parent section without offering edits', async () => {
  const api = createMockItemApi()
  const get = api.projects.get
  api.projects.get = async (id) => ({ ...await get(id), role: 'VIEWER' })
  const { user } = renderApp(path, api)

  expect(await screen.findByText(/Only users with edit access/)).toBeVisible()
  await user.click(screen.getByRole('link', { name: 'View relations' }))
  expect(await screen.findByRole('region', { name: 'Threat scenarios' })).toHaveFocus()
  expect(screen.queryByRole('button', { name: 'Add threat scenario' })).toBeNull()
})

it('explains where to create a missing parent', async () => {
  const api = createMockItemApi()
  api.content.threatScenarios = async () => []
  renderApp(path, api)

  expect(await screen.findByText(/This item has no threat scenarios/)).toBeVisible()
  expect(screen.getByRole('link', { name: 'View relations' })).toHaveAttribute('href', path + '/relations#parent')
})

it('links a threat to a damage scenario even when that parent is itself unassigned', async () => {
  const api = createMockItemApi()
  await api.damageScenarios.unlinkAsset('headlamp', 'ds-01', 'a-01')
  const { user } = renderApp('/projects/headlamp/threat-scenarios/ts-03', api)
  const action = 'Link to damage scenario'
  await user.click(await screen.findByRole('link', { name: action }))
  await user.click(await screen.findByRole('button', { name: 'Add damage scenario' }))
  await user.click(await screen.findByRole('button', { name: /^DS-1 / }))
  expect(await screen.findByRole('link', { name: 'Relations 1' })).toBeVisible()
  expect(screen.queryByRole('link', { name: action })).toBeNull()
})

it('offers the asset control on an unassigned damage scenario', async () => {
  const api = createMockItemApi()
  await api.damageScenarios.unlinkAsset('headlamp', 'ds-01', 'a-01')
  const { user } = renderApp('/projects/headlamp/damage-scenarios/ds-01', api)
  await user.click(await screen.findByRole('link', { name: 'Link to asset' }))
  expect(await screen.findByRole('button', { name: 'Add asset' })).toHaveFocus()
})

it('points to the item assets when none has a security property', async () => {
  const api = createMockItemApi()
  await api.damageScenarios.unlinkAsset('headlamp', 'ds-01', 'a-01')
  const assets = api.content.assets
  api.content.assets = async (...args) => (await assets(...args)).map((asset) => ({ ...asset, properties: [] }))
  renderApp('/projects/headlamp/damage-scenarios/ds-01', api)

  expect(await screen.findByText(/at least one security property/)).toBeVisible()
  expect(screen.getByRole('link', { name: 'View item assets' })).toHaveAttribute('href', '/projects/headlamp/items/i-01/assets')
})
