import { act, screen, waitFor, within } from '@testing-library/react'
import { describe, expect, it } from 'vitest'
import { createMockItemApi } from '@/test/mocks/mockItemApi'
import { ApiError } from '../../api/errors'
import { holdRequest } from '../../test/holdRequest'
import { openTree } from '../../test/openTree'
import { renderApp } from '../../test/renderApp'

type App = ReturnType<typeof renderApp>

const project = '/projects/headlamp'
const threat = `${project}/threat-scenarios/ts-01`
const impact = `${project}/damage-scenarios/ds-01/impact`

const location = () => screen.getByTestId('location')
const question = () => screen.findByRole('alertdialog', { name: 'Save your changes?' })
const noQuestion = () => expect(screen.queryByRole('alertdialog')).not.toBeInTheDocument()
const choose = async (user: App['user'], name: string) => user.click(within(await screen.findByRole('alertdialog')).getByRole('button', { name }))
const notes = () => screen.findByLabelText('Technical notes')
const tab = (name: string | RegExp) => within(screen.getByRole('navigation', { name: /tabs|sections/i })).getByRole('link', { name })
const fail = () => Promise.reject(new ApiError(500, 'Server error'))

/** Opens the threat scenario with one unsaved edit. */
async function editThreat(api = createMockItemApi()) {
  const app = renderApp(threat, api)
  await app.user.type(await notes(), ' draft')
  return app
}

/** Fires `beforeunload` as a reload does; true if the browser would ask. */
function reloadAsks() {
  const event = new Event('beforeunload', { cancelable: true })
  window.dispatchEvent(event)
  return event.defaultPrevented
}

describe('leaving a form with unsaved edits', () => {
  it.each<[string, (app: App) => Promise<void>, string]>([
    ['a tab', ({ user }) => user.click(tab(/^Relations/)), `${threat}/relations`],
    ['the graph', ({ user }) => user.click(screen.getByRole('button', { name: 'Graph' })), `${threat}?view=graph`],
    ['a tree entry', async ({ user }) => {
      await openTree()
      await user.click(within(screen.getByRole('navigation', { name: 'Project elements' })).getByRole('link', { name: /AS-1 / }))
    }, `${project}/assets/a-01`],
  ])('asks before %s opens, keeps the draft on Cancel and leaves on Discard', async (_, leave, destination) => {
    const app = await editThreat()
    await leave(app)
    await question()
    expect(location()).toHaveTextContent(threat)

    await choose(app.user, 'Cancel')
    await waitFor(noQuestion)
    expect(location().textContent).toBe(threat)
    expect((await notes() as HTMLTextAreaElement).value).toMatch(/ draft$/)
    await waitFor(async () => expect(await notes()).toHaveFocus())

    await leave(app)
    await choose(app.user, 'Discard')
    await waitFor(() => expect(location().textContent).toBe(destination))
    expect((await app.api.threatScenarios.get('headlamp', 'ts-01')).technical_notes ?? '').not.toMatch(/draft/)
  })

  it('asks on browser Back and goes back after saving', async () => {
    const app = renderApp(`${threat}/relations`)
    await app.user.click(await screen.findByRole('link', { name: 'Definition' }))
    await app.user.type(await notes(), ' draft')

    await act(async () => { await app.router.navigate(-1) })
    await question()
    expect(location().textContent).toBe(threat)
    await choose(app.user, 'Save')

    await waitFor(() => expect(location().textContent).toBe(`${threat}/relations`))
    expect((await app.api.threatScenarios.get('headlamp', 'ts-01')).technical_notes).toMatch(/ draft$/)
  })

  it('asks before the link to a prerequisite leaves the asset', async () => {
    const { user } = renderApp(`${project}/assets/a-01`)
    await user.click(await screen.findByRole('checkbox', { name: /Confidentiality/ }))
    await user.click(screen.getByRole('button', { name: 'Why Integrity is locked' }))
    await user.click(await screen.findByRole('link', { name: 'Open Relations' }))
    await choose(user, 'Cancel')
    await waitFor(noQuestion)
    expect(location().textContent).toBe(`${project}/assets/a-01`)
    expect(screen.getByRole('checkbox', { name: /Confidentiality/ })).toBeChecked()
  })

  it('stays when Escape closes the question', async () => {
    const { user } = await editThreat()
    await user.click(tab(/^Relations/))
    await question()
    await user.keyboard('{Escape}')
    await waitFor(noQuestion)
    expect(location().textContent).toBe(threat)
  })

  // Each core form, with one edit and the tab that is opened instead.
  it.each<[string, string, (user: App['user']) => Promise<void>, RegExp]>([
    ['item definition', `${project}/items/i-01`, async (user) => user.type(await screen.findByLabelText(/^Name/), '!'), /^Assets/],
    ['asset definition', `${project}/assets/a-01`, async (user) => user.click(await screen.findByRole('checkbox', { name: /Confidentiality/ })), /^Relations/],
    ['damage scenario definition', `${project}/damage-scenarios/ds-01`, async (user) => user.type(await screen.findByLabelText(/^Name/), '!'), /^Relations/],
    ['impact', impact, async (user) => user.click((await screen.findAllByRole('radio', { name: 'Negligible' }))[1]), /^Definition/],
    ['threat scenario definition', threat, async (user) => user.type(await notes(), '!'), /^Risks/],
    ['attack path definition', `${project}/attack-paths/ap-01`, async (user) => user.type(await screen.findByLabelText(/^Name/), '!'), /^Relations/],
    ['attack path rating', `${project}/attack-paths/ap-01/rating`, async (user) => user.type(await screen.findByLabelText('Rationale'), '!'), /^Relations/],
  ])('saves the %s before leaving and opens the chosen tab', async (_, path, edit, destination) => {
    const { user } = renderApp(path)
    await edit(user)
    const link = tab(destination)
    const href = link.getAttribute('href')!
    expect(reloadAsks()).toBe(true)
    await user.click(link)
    await choose(user, 'Save')

    await waitFor(() => expect(location().textContent).toBe(href))
    noQuestion()
    expect(reloadAsks()).toBe(false)
    // Coming back shows the saved values, with nothing left to save.
    await user.click(tab(path === impact ? /^Impact/ : path.endsWith('/rating') ? /^Rating/ : 'Definition'))
    expect(await screen.findByRole('button', { name: 'Saved' })).toBeDisabled()
  })
})

describe('a save that does not succeed', () => {
  it('keeps the user, the draft and the message', async () => {
    const api = createMockItemApi()
    api.threatScenarios.update = fail
    const { user } = await editThreat(api)
    await user.click(tab(/^Relations/))
    await choose(user, 'Save')

    const message = await screen.findByText('The threat scenario could not be saved. Please try again.')
    await waitFor(noQuestion)
    await waitFor(() => expect(message).toHaveFocus())
    expect(location().textContent).toBe(threat)
    expect((await notes() as HTMLTextAreaElement).value).toMatch(/ draft$/)

    // The message is still there, but leaving again is a new decision.
    await user.click(tab(/^Relations/))
    await question()
  })

  it('focuses a required field that is empty', async () => {
    const { user } = renderApp(threat)
    const name = await screen.findByLabelText(/^Name/)
    await user.clear(name)
    await user.click(tab(/^Relations/))
    await choose(user, 'Save')

    await waitFor(noQuestion)
    await waitFor(() => expect(name).toHaveFocus())
    expect(name).toBeInvalid()
    expect(location().textContent).toBe(threat)
  })

  it('stays on a partial failure and only has the rest left to save', async () => {
    const api = createMockItemApi()
    const { setTargets } = api.threatScenarios
    api.threatScenarios.setTargets = fail
    const { user } = await editThreat(api)
    const targets = within(screen.getByRole('group', { name: 'Targeted assets and compromised properties' }))
    await user.click(targets.getAllByRole('checkbox', { checked: true })[0])
    await user.click(tab(/^Relations/))
    await choose(user, 'Save')

    await waitFor(noQuestion)
    expect(location().textContent).toBe(threat)
    expect((await api.threatScenarios.get('headlamp', 'ts-01')).technical_notes).toMatch(/ draft$/)

    api.threatScenarios.setTargets = setTargets
    await user.click(tab(/^Relations/))
    await choose(user, 'Save')
    await waitFor(() => expect(location().textContent).toBe(`${threat}/relations`))
  })
})

async function leaveWhileSaving(succeeds: boolean) {
  const api = createMockItemApi()
  const { held, release } = holdRequest(succeeds ? api.threatScenarios.update : fail as typeof api.threatScenarios.update)
  api.threatScenarios.update = held
  const app = await editThreat(api)
  await app.user.click(screen.getByRole('button', { name: 'Save' }))
  await app.user.click(tab(/^Relations/))
  const dialog = await screen.findByRole('alertdialog', { name: 'Saving changes…' })
  return { ...app, dialog, release }
}

describe('leaving while a save runs', () => {
  it('leaves by itself once the changes are saved', async () => {
    const { dialog, release } = await leaveWhileSaving(true)
    expect(reloadAsks()).toBe(true)
    // The request cannot be taken back, so there is nothing to discard.
    expect(within(dialog).getByRole('button', { name: 'Discard' })).toBeDisabled()
    await act(release)
    await waitFor(() => expect(location().textContent).toBe(`${threat}/relations`))
  })

  it('stays if saving fails, so the failure is not missed', async () => {
    const { release } = await leaveWhileSaving(false)
    await act(release)
    await waitFor(noQuestion)
    expect(location().textContent).toBe(threat)
    expect(screen.getByText('The threat scenario could not be saved. Please try again.')).toBeInTheDocument()
  })

  it('does not leave after Stay, although the save succeeds', async () => {
    const { user, release } = await leaveWhileSaving(true)
    await choose(user, 'Cancel')
    await waitFor(noQuestion)
    await act(release)
    expect(await screen.findByRole('button', { name: 'Saved' })).toBeInTheDocument()
    expect(location().textContent).toBe(threat)
  })

  it('asks about what was edited after the save started', async () => {
    const api = createMockItemApi()
    const { held, release } = holdRequest(api.threatScenarios.update)
    api.threatScenarios.update = held
    const { user } = await editThreat(api)
    await user.click(screen.getByRole('button', { name: 'Save' }))
    await user.type(await notes(), ' more')
    await user.click(tab(/^Relations/))
    await screen.findByRole('alertdialog', { name: 'Saving changes…' })
    await act(release)

    await question()
    expect(location().textContent).toBe(threat)
  })
})

describe('leaving without a question', () => {
  // An import or another API client can store them untrimmed.
  it.each([
    ['items/i-01', 'items', 'name'],
    ['assets/a-01', 'assets', 'name'],
    ['damage-scenarios/ds-01', 'damageScenarios', 'title'],
    ['threat-scenarios/ts-01', 'threatScenarios', 'title'],
    ['attack-paths/ap-01', 'attackPaths', 'title'],
  ] as const)('does not take spaces around the stored texts of %s for an edit', async (path, service, key) => {
    const api = createMockItemApi()
    const target = api[service] as { get: (projectId: string, id: string) => Promise<object> }
    const { get } = target
    target.get = async (projectId, id) => ({
      ...await get(projectId, id),
      [key]: ' Stored name ',
      ...(service === 'attackPaths' && { attack_steps_and_weaknesses: [{ description: 'Open the housing ' }, { description: '' }] }),
    })
    const { user } = renderApp(`${project}/${path}`, api)

    expect(await screen.findByLabelText(/^Name/)).toHaveValue(' Stored name ')
    expect(screen.getByRole('button', { name: 'Saved' })).toBeDisabled()
    expect(reloadAsks()).toBe(false)
    await user.click(tab(/^Relations|^Assets/))
    noQuestion()
  })

  it('leaves a form that was not edited or is back to its saved values', async () => {
    const { user } = renderApp(threat)
    await user.type(await notes(), 'x')
    expect(reloadAsks()).toBe(true)
    await user.keyboard('{Backspace}')
    expect(reloadAsks()).toBe(false)
    await user.click(tab(/^Relations/))
    expect(location().textContent).toBe(`${threat}/relations`)
    noQuestion()
  })

  it('keeps the draft without a question where the form stays, e.g. for another path to the same element', async () => {
    const { user, router } = renderApp(`${project}/damage-scenarios/ds-01`)
    const name = await screen.findByLabelText(/^Name/)
    await user.type(name, '!')
    await act(async () => { await router.navigate(`${project}/damage-scenarios/ds-01?itemId=i-01`) })
    expect(location()).toHaveTextContent('itemId=i-01')
    noQuestion()
    expect((name as HTMLInputElement).value).toMatch(/!$/)
  })

  it('does not ask about the edits of an element that was just deleted', async () => {
    const { user } = await editThreat()
    await user.click(screen.getByRole('button', { name: 'Delete threat scenario' }))
    await user.click(within(await screen.findByRole('alertdialog')).getByRole('button', { name: /^Delete/ }))
    await waitFor(() => expect(location()).toHaveTextContent(`${project}/items/i-01`))
    noQuestion()
  })

  it('asks again when Back returns to the page a deletion led to', async () => {
    const app = await editThreat()
    await app.user.click(screen.getByRole('button', { name: 'Delete threat scenario' }))
    await app.user.click(within(await screen.findByRole('alertdialog')).getByRole('button', { name: /^Delete/ }))
    await waitFor(() => expect(location()).toHaveTextContent(`${project}/items/i-01`))
    await act(async () => { await app.router.navigate(`${project}/assets/a-01`) })
    await app.user.type(await screen.findByLabelText(/^Name/), '!')
    await act(async () => { await app.router.navigate(-1) })
    await question()
  })
})
