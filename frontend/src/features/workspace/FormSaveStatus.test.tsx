import { act, screen, within } from '@testing-library/react'
import { describe, expect, it } from 'vitest'
import { createMockItemApi } from '@/test/mocks/mockItemApi'
import { createMockProjectApi } from '@/test/mocks/mockProjectApi'
import { ApiError } from '../../api/errors'
import { i18n } from '../../i18n'
import { holdRequest } from '../../test/holdRequest'
import { renderApp } from '../../test/renderApp'

type App = ReturnType<typeof renderApp>
type Api = ReturnType<typeof createMockItemApi>

const project = '/projects/headlamp'
const threat = `${project}/threat-scenarios/ts-01`
const impact = `${project}/damage-scenarios/ds-01/impact`
const rating = `${project}/attack-paths/ap-01/rating`

const save = () => screen.findByRole('button', { name: 'Save' })
const notes = () => screen.findByLabelText('Technical notes')
const shown = (text: string) => screen.findByText(text)
/** What a screen reader gets from the live region; the toast and the alert announce the rest. */
const announced = (text: string) => screen.queryAllByRole('status').some((region) => within(region).queryByText(text, { ignore: '[aria-hidden]' }))
const fail = (status = 500) => () => Promise.reject(new ApiError(status, 'Failed'))

const editName = async ({ user }: App) => user.type(await screen.findByLabelText(/^Name/), ' v2')
const editRationale = async ({ user }: App) => user.type(await screen.findByRole('textbox', { name: 'Rationale' }), ' v2')
const rateSafety = async ({ user }: App) =>
  user.click(within(await screen.findByRole('radiogroup', { name: 'Safety' })).getByRole('radio', { name: 'Major' }))

/** Holds a request like the network does; without that, a mock answers before the form shows that it is saving. */
function hold<Key extends string>(service: Record<Key, (...args: never[]) => Promise<unknown>>, method: Key) {
  const { held, release } = holdRequest(service[method])
  service[method] = held
  return release
}

describe('save status of a form', () => {
  it.each<[string, string, (api: Api) => () => Promise<void>, (app: App) => Promise<void>]>([
    ['item', `${project}/items/i-01`, (api) => hold(api.items, 'update'), editName],
    ['asset', `${project}/assets/a-01`, (api) => hold(api.assets, 'update'), editName],
    ['damage scenario', `${project}/damage-scenarios/ds-01`, (api) => hold(api.damageScenarios, 'update'), editName],
    ['impact', impact, (api) => hold(api.damageScenarios, 'updateImpactRatings'), rateSafety],
    ['threat scenario', threat, (api) => hold(api.threatScenarios, 'update'), editName],
    ['attack path', `${project}/attack-paths/ap-01`, (api) => hold(api.attackPaths, 'update'), editName],
    ['rating', rating, (api) => hold(api.attackPaths, 'updateRating'), editRationale],
  ])('follows an edit of the %s until it is saved', async (_, path, holdSave, edit) => {
    const api = createMockItemApi()
    const release = holdSave(api)
    const app = renderApp(path, api)
    expect(await shown('No unsaved changes')).toBeVisible()

    await edit(app)
    expect(await shown('Unsaved changes')).toBeVisible()
    expect(announced('Unsaved changes')).toBe(true)
    expect(await save()).toHaveAccessibleDescription('Unsaved changes')

    await app.user.click(await save())
    expect(await shown('Saving changes…')).toBeVisible()
    expect(announced('Saving changes…')).toBe(true)

    await act(release)
    expect(await shown('All changes saved')).toBeVisible()
    expect(announced('All changes saved')).toBe(false)
    expect(screen.getByRole('button', { name: 'Saved' })).toHaveAccessibleDescription('All changes saved')
  })

  it('names the running save once and as the reason why Next is disabled', async () => {
    const api = createMockItemApi()
    hold(api.items, 'update')
    const app = renderApp(`${project}/items/i-01`, api)
    await editName(app)
    expect(screen.getByRole('button', { name: 'Next: Assets' })).toHaveAccessibleDescription('Save your changes to continue.')

    await app.user.click(await save())
    expect(await shown('Saving changes…')).toBeVisible()
    expect(screen.getByRole('button', { name: 'Next: Assets' })).toHaveAccessibleDescription('Saving changes…')
  })

  it('goes back to no unsaved changes when an edit is reverted', async () => {
    const { user } = renderApp(threat)
    await user.type(await notes(), 'x')
    expect(await shown('Unsaved changes')).toBeVisible()
    await user.type(await notes(), '{Backspace}')
    expect(await shown('No unsaved changes')).toBeVisible()
  })

  it('shows a running save and keeps an edit made meanwhile unsaved', async () => {
    const api = createMockItemApi()
    const release = hold(api.threatScenarios, 'update')
    const { user } = renderApp(threat, api)
    await user.type(await notes(), ' draft')
    await user.click(await save())
    expect(await shown('Saving changes…')).toBeVisible()
    expect(announced('Saving changes…')).toBe(true)

    await user.type(await notes(), ' more')
    expect(screen.getByText('Saving changes…')).toBeVisible()
    await act(release)
    expect(await shown('Unsaved changes')).toBeVisible()
    expect(screen.queryByText('All changes saved')).not.toBeInTheDocument()
  })

  it.each([
    [500, 'The threat scenario could not be saved. Please try again.'],
    [412, /^This record has changed\./],
  ])('says that saving failed (%s) next to the reason and keeps the edits', async (status, reason) => {
    const api = createMockItemApi()
    const { update } = api.threatScenarios
    api.threatScenarios.update = fail(status)
    const { user } = renderApp(threat, api)
    await user.type(await notes(), ' draft')
    await user.click(await save())

    expect(await shown('Save failed')).toBeVisible()
    expect(announced('Save failed')).toBe(false)
    expect(screen.getByRole('alert')).toHaveTextContent(reason)
    expect((await notes() as HTMLTextAreaElement).value).toMatch(/ draft$/)

    api.threatScenarios.update = update
    await user.click(await save())
    expect(await screen.findByRole('button', { name: 'Saved' })).toHaveAccessibleDescription('All changes saved')
    expect(screen.queryByRole('alert')).not.toBeInTheDocument()
  })

  it('does not confirm a threat scenario whose targets were not saved', async () => {
    const api = createMockItemApi()
    api.threatScenarios.setTargets = fail()
    const { user } = renderApp(threat, api)
    await user.type(await notes(), ' draft')
    await user.click(screen.getAllByRole('checkbox', { checked: false })[0])
    await user.click(await save())

    expect(await shown('Save failed')).toBeVisible()
    expect(screen.getByRole('alert')).toHaveTextContent('The fields were saved, but the targets could not be saved. Please try again.')
  })

  it('drops the error once the reloaded impact ratings contain every edit', async () => {
    const api = createMockItemApi()
    const { updateImpactRatings } = api.damageScenarios
    api.damageScenarios.updateImpactRatings = async (...args) => {
      await updateImpactRatings(...args)
      throw new ApiError(502, 'Answer lost')
    }
    const app = renderApp(impact, api)
    const { user } = app
    await rateSafety(app)
    await user.click(await save())

    expect(await shown('No unsaved changes')).toBeVisible()
    expect(screen.queryByRole('alert')).not.toBeInTheDocument()
    expect(screen.getByRole('radiogroup', { name: 'Safety' })).toBeInTheDocument()
  })

  it('does not call a form saved after its rating was deleted', async () => {
    const api = createMockItemApi()
    const release = hold(api.attackPaths, 'updateRating')
    const app = renderApp(rating, api)
    const { user } = app
    await editRationale(app)
    await user.click(await save())
    await act(release)
    expect(await shown('All changes saved')).toBeVisible()

    await user.click(screen.getByRole('button', { name: 'Delete rating' }))
    await user.click(within(screen.getByRole('alertdialog')).getByRole('button', { name: 'Delete rating' }))
    expect(await shown('No unsaved changes')).toBeVisible()
  })

  it('explains in the header why an empty rating cannot be saved', async () => {
    const api = createMockItemApi()
    api.attackPaths.rating = async () => null
    const app = renderApp(rating, api)
    const header = await screen.findByRole('button', { name: 'Save changes' })
    expect(header).toBeDisabled()
    expect(header.parentElement).toHaveAttribute('title', 'No unsaved changes')

    await editRationale(app)
    expect(header).toBeEnabled()
    expect(header.parentElement).not.toHaveAttribute('title')
  })

  it('gives the reason instead of a save status in a read-only project', async () => {
    const projects = createMockProjectApi()
    await projects.archive('headlamp')
    renderApp(threat, createMockItemApi(), projects)

    expect(await shown('Unarchive this project before saving changes.')).toBeVisible()
    expect(screen.queryByText('No unsaved changes')).not.toBeInTheDocument()
    for (const button of screen.getAllByRole('button', { name: 'Read-only' })) {
      expect(button).toHaveAccessibleDescription('Unarchive this project before saving changes.')
    }
  })

  it('is translated', async () => {
    await i18n.changeLanguage('de')
    const { user } = renderApp(threat)
    expect(await shown('Keine ungespeicherten Änderungen')).toBeVisible()
    await user.type(await screen.findByLabelText('Technische Notizen'), 'x')
    expect(await shown('Ungespeicherte Änderungen')).toBeVisible()
  })
})
