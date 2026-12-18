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
