import { act, screen } from '@testing-library/react'
import { describe, expect, it } from 'vitest'
import type { Project } from '../../api/models/project'
import { createMockItemApi } from '../../test/mocks/mockItemApi'
import { notifications } from '../../test/notifications'
import { renderApp } from '../../test/renderApp'

const project = '/projects/headlamp'
const elements = [
  { type: 'item', page: `${project}/items/i-01`, tab: 'assets', name: 'Headlamp system' },
  { type: 'asset', page: `${project}/assets/a-01`, tab: 'relations', name: 'Headlamp on/off command' },
  { type: 'damage scenario', page: `${project}/damage-scenarios/ds-01`, tab: 'impact', name: 'Headlamp turns off while driving at night' },
  { type: 'threat scenario', page: `${project}/threat-scenarios/ts-01`, tab: 'treatment', name: 'Spoofed headlamp command on the CAN bus' },
  { type: 'attack path', page: `${project}/attack-paths/ap-01`, tab: 'rating', name: 'Compromised navigation ECU via cellular' },
]
const definition = elements[2].page

const findRename = () => screen.findByRole('link', { name: 'Rename' })
const findName = () => screen.findByRole('textbox', { name: /^Name/ })
const location = () => screen.getByTestId('location').textContent

describe('renaming from the element heading', () => {
  it.each(elements)('opens the name field of the $type from another tab', async ({ page, tab, name }) => {
    const { user } = renderApp(`${page}/${tab}?itemId=i-01`)

    await user.click(await findRename())

    const field = await findName()
    expect(field).toHaveFocus()
    expect(field).toHaveValue(name)
    expect(location()).toBe(`${page}?itemId=i-01`)
    expect(screen.getByRole('heading', { level: 1 })).toHaveAccessibleName(new RegExp(`^${name}, `))
  })

  it.each(elements)('leaves the graph for the name field of the $type', async ({ page }) => {
    const { user } = renderApp(`${page}?itemId=i-01&view=graph`)

    await user.click(await findRename())

    expect(await findName()).toHaveFocus()
    expect(location()).toBe(`${page}?itemId=i-01`)
  })

  it('keeps unsaved edits on the Definition tab and can be used again', async () => {
    const { user } = renderApp(definition)
    const field = await findName()
    const harm = screen.getByLabelText('Harm to road user')
    await user.type(field, ' and in fog')
    await user.clear(harm)
    await user.type(harm, 'Collision')

    for (let use = 0; use < 2; use++) {
      await user.click(await findRename())
      expect(field).toHaveFocus()
      await user.click(harm)
      expect(harm).toHaveFocus()
    }

    expect(field).toHaveValue(`${elements[2].name} and in fog`)
    expect(harm).toHaveValue('Collision')
  })

  it('does not take the focus back after saving or loading again', async () => {
    const { user, queryClient } = renderApp(`${definition}/impact`)
    await user.click(await findRename())
    await user.keyboard('Headlamp fails')
    const save = screen.getByRole('button', { name: 'Save' })
    await user.click(save)

    await notifications().findByText('Damage scenario “Headlamp fails” saved')
    expect(await findName()).not.toHaveFocus()
    expect(await screen.findByRole('heading', { name: /^Headlamp fails, / })).toBeInTheDocument()

    screen.getByLabelText('Harm to road user').focus()
    await act(() => queryClient.invalidateQueries())
    expect(screen.getByLabelText('Harm to road user')).toHaveFocus()
  })

  it.each<[string, Partial<Project>]>([
    ['for viewers', { role: 'VIEWER' }],
    ['in archived projects', { archived: true }],
  ])('is not offered %s', async (_, access) => {
    const api = createMockItemApi()
    const { get } = api.projects
    api.projects.get = async (id) => ({ ...await get(id), ...access })
    renderApp(definition, api)

    expect(await screen.findAllByRole('button', { name: 'Read-only' })).toHaveLength(2)
    expect(screen.getByRole('heading', { level: 1 })).toBeInTheDocument()
    expect(screen.queryByRole('link', { name: 'Rename' })).not.toBeInTheDocument()
  })
})
