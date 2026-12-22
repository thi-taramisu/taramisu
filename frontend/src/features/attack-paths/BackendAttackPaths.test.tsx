import { notifications } from '@/test/notifications'
import { cleanup, screen, waitFor, within } from '@testing-library/react'
import { http, HttpResponse } from 'msw'
import { setupServer } from 'msw/node'
import { afterAll, afterEach, beforeAll, describe, expect, it } from 'vitest'
import { QueryClient } from '@tanstack/react-query'
import { createApiClient } from '../../api/client'
import { createItemApi } from '../../api/items'
import { createMockItemApi } from '@/test/mocks/mockItemApi'
import type { components } from '../../api/schema'
import { renderApp } from '../../test/renderApp'

const server = setupServer()
const baseUrl = 'http://api.test'
beforeAll(() => server.listen({ onUnhandledFrame: 'error' }))
afterEach(() => server.resetHandlers())
afterAll(() => server.close())
type Path = components['schemas']['AttackPathBody']
type Rating = components['schemas']['AttackFeasibilityRatingBody']

async function setup({ readOnly = false, steps, initialRating = null }: { readOnly?: boolean; steps?: unknown; initialRating?: Rating | null } = {}) {
  const api = createMockItemApi()
  const project = await api.projects.create({ name: 'Backend project' })
  const originalGet = api.projects.get
  if (readOnly) api.projects.get = async (id) => ({ ...await originalGet(id), role: 'VIEWER' })
  const item = { id: 'item-1', name: 'ECU', tara_project_id: project.id, display_id: 'IT-1', version: 1, scope_type: 'ITEM', created_at: '2026-11-29T10:00:00Z' }
  let paths: Path[] = [{ id: 'path-1', display_id: 'AP-100', item_definition_id: item.id, title: 'Diagnostic exploit', version: 2, initial_rating_method: 'ATTACK_POTENTIAL', is_partial_early_stage: true, ...(steps !== undefined && { attack_steps_and_weaknesses: steps }) }]
  let rating: Rating | null = initialRating
  const patches: object[] = []
  const pathsUrl = `${baseUrl}/api/v1/item-definitions/${item.id}/attack-paths`
  const memberUrl = `${pathsUrl}/:id`
  const ratingUrl = `${pathsUrl}/:id/feasibility-rating`
  server.use(
    http.get(`${baseUrl}/api/v1/projects/${project.id}/item-definitions`, () => HttpResponse.json([item])),
    http.get(`${baseUrl}/api/v1/projects/${project.id}/item-definitions/${item.id}`, () => HttpResponse.json(item)),
    http.get(`${baseUrl}/api/v1/item-definitions/${item.id}/assets`, () => HttpResponse.json([])),
    http.get(`${baseUrl}/api/v1/item-definitions/${item.id}/damage-scenarios`, () => HttpResponse.json([])),
    http.get(`${baseUrl}/api/v1/item-definitions/${item.id}/damage-scenario-asset-properties`, () => HttpResponse.json([])),
    http.get(`${baseUrl}/api/v1/item-definitions/${item.id}/threat-scenarios`, () => HttpResponse.json([])),
    http.get(`${baseUrl}/api/v1/item-definitions/${item.id}/threat-damage-links`, () => HttpResponse.json([])),
    http.get(`${baseUrl}/api/v1/item-definitions/${item.id}/threat-attack-path-links`, () => HttpResponse.json([])),
    http.get(pathsUrl, () => HttpResponse.json(paths)),
    http.get(memberUrl, ({ params }) => {
      const path = paths.find((entry) => entry.id === params.id)
      return path ? HttpResponse.json(path) : HttpResponse.json({ detail: 'not found' }, { status: 404 })
    }),
    http.post(pathsUrl, async ({ request }) => {
      const body = await request.json() as { title: string }
      const path: Path = { ...paths[0]!, id: 'created-path', display_id: 'AP-101', version: 1, title: body.title }
      paths.push(path)
      return HttpResponse.json(path, { status: 201 })
    }),
    http.patch(memberUrl, async ({ request, params }) => {
      const path = paths.find((entry) => entry.id === params.id)!
      expect(request.headers.get('If-Match')).toBe(`"${path.version}"`)
      const body = await request.json() as object
      patches.push(body)
      Object.assign(path, body, { version: path.version + 1 })
      return HttpResponse.json(path)
    }),
    http.delete(memberUrl, ({ request, params }) => {
      expect(request.headers.get('If-Match')).toBe('"2"')
      paths = paths.filter((entry) => entry.id !== params.id)
      return new HttpResponse(null, { status: 204 })
    }),
    http.get(ratingUrl, () => rating ? HttpResponse.json(rating) : HttpResponse.json({ detail: 'unrated' }, { status: 404 })),
    http.put(ratingUrl, async ({ request }) => {
      expect(request.headers.get('If-Match')).toBe(rating ? `"${rating.version}"` : null)
      expect(request.headers.get('If-None-Match')).toBe(rating ? null : '*')
      rating = { id: 'rating-1', attack_path_id: 'path-1', ...await request.json() as object, version: (rating?.version ?? 0) + 1 }
      return HttpResponse.json(rating)
    }),
    http.delete(ratingUrl, ({ request }) => {
      expect(request.headers.get('If-Match')).toBe(`"${rating!.version}"`)
      rating = null
      return new HttpResponse(null, { status: 204 })
    }),
  )
  // Shared with the app, as in `ApiProvider`, so its invalidations reach the tree cached by the item API.
  const queryClient = new QueryClient({ defaultOptions: { queries: { retry: false } } })
  const real = createItemApi(createApiClient({ baseUrl }), queryClient)
  Object.assign(api, { items: real.items, content: real.content, attackPaths: real.attackPaths })
  const page = `/projects/${project.id}/attack-paths/path-1`
  const renderPage = (path: string) => renderApp(path, api, api.projects, undefined, queryClient)
  return { api, page, renderPage, patches, pathsUrl, memberUrl, getRating: () => rating, project, item }
}

describe('backend attack path workspace', () => {
  it('creates and opens a standalone path in the selected item', async () => {
    const { renderPage, page } = await setup()
    const { user } = renderPage(page)
    await screen.findByRole('heading', { name: 'Diagnostic exploit, Attack path AP-100' })
    await user.click(screen.getByRole('button', { name: /New/ }))
    await user.click(screen.getByRole('menuitem', { name: 'Attack path' }))
    const dialog = await screen.findByRole('dialog')
    await user.type(within(dialog).getByLabelText(/Name/), 'New exploit')
    await user.click(within(dialog).getByRole('button', { name: 'Create & open' }))
    expect(await screen.findByRole('heading', { name: 'New exploit, Attack path AP-101' })).toBeInTheDocument()
    expect(screen.getByTestId('location')).toHaveTextContent('/attack-paths/created-path')
    expect(await screen.findByRole('link', { name: /AP-101 New exploit/ })).toBeInTheDocument()
  })

  it('persists definition edits across remounts and uses the new version for another save', async () => {
    const { renderPage, page } = await setup()
    let { user } = renderPage(page)
    await user.clear(await screen.findByLabelText(/Name/))
    await user.type(screen.getByLabelText(/Name/), 'Edited exploit')
    await user.click(screen.getByRole('button', { name: 'Save' }))
    await notifications().findByText('Attack path “Edited exploit” saved')
    await user.type(screen.getByLabelText(/Name/), ' again')
    await user.click(screen.getByRole('button', { name: 'Save' }))
    await notifications().findByText('Attack path “Edited exploit again” saved')
    cleanup()
    ;({ user } = renderPage(page))
    expect(await screen.findByLabelText(/Name/)).toHaveValue('Edited exploit again')
    expect(await screen.findByRole('link', { name: /AP-100 Edited exploit again/ })).toBeInTheDocument()
  })

  it('keeps steps in an unsupported format read-only and leaves them out of the save', async () => {
    const { renderPage, page, patches } = await setup({ steps: { legacy: 'steps' } })
    const { user } = renderPage(page)
    expect(await screen.findByRole('note')).toHaveTextContent('format this view cannot edit')
    expect(screen.queryByRole('button', { name: /Add step/i })).not.toBeInTheDocument()
    await user.type(screen.getByLabelText(/Name/), ' v2')
    await user.click(screen.getByRole('button', { name: 'Save' }))
    await notifications().findByText('Attack path “Diagnostic exploit v2” saved')
    expect(patches).toEqual([expect.not.objectContaining({ attack_steps_and_weaknesses: expect.anything() })])
    expect(patches[0]).toMatchObject({ title: 'Diagnostic exploit v2' })
  })

  it('keeps unsaved input and explains a stale-version rejection', async () => {
    const { renderPage, page, memberUrl } = await setup()
    server.use(http.patch(memberUrl, () => HttpResponse.json({ detail: 'changed' }, { status: 412 })))
    const { user } = renderPage(page)
    await user.type(await screen.findByLabelText(/Name/), ' edited')
    await user.click(screen.getByRole('button', { name: 'Save' }))
    expect(await screen.findByRole('alert')).toHaveTextContent('This record has changed')
    expect(screen.getByLabelText(/Name/)).toHaveValue('Diagnostic exploit edited')
  })

  it('creates, replaces, clears and deletes a rating without losing zero-valued factors', async () => {
    const { renderPage, page, getRating } = await setup()
    const { user } = renderPage(`${page}/rating`)
    for (const name of ['Elapsed time', 'Specialist expertise', 'Knowledge of the item', 'Window of opportunity', 'Equipment']) {
      const group = within(await screen.findByRole('radiogroup', { name }))
      await user.click(group.getAllByRole('radio')[0]!)
    }
    await user.click(screen.getByRole('button', { name: 'Save' }))
    await notifications().findByText('Feasibility rating saved')
    expect(getRating()).toMatchObject({ version: 1, ap_total_score: 0, feasibility_rating: 'HIGH' })
    await user.click(screen.getByRole('button', { name: 'Clear Elapsed time' }))
    await user.click(screen.getByRole('button', { name: 'Save' }))
    await waitFor(() => expect(getRating()).toMatchObject({ version: 2 }))
    expect(getRating()).not.toHaveProperty('ap_total_score')
    await user.click(screen.getByRole('button', { name: 'Delete rating' }))
    const dialog = await screen.findByRole('alertdialog')
    await user.click(within(dialog).getByRole('button', { name: 'Delete rating' }))
    expect(await screen.findByText('5 of 5 factors open')).toBeInTheDocument()
    expect(getRating()).toBeNull()
    expect(screen.queryByRole('button', { name: 'Delete rating' })).not.toBeInTheDocument()
    expect(screen.queryByRole('button', { name: 'Saved' })).not.toBeInTheDocument()
  })

  it.each(['CVSS', 'ATTACK_VECTOR'] as const)('leaves an existing %s rating read-only', async (method) => {
    const stored = { id: 'rating-1', attack_path_id: 'path-1', rating_method: method, version: 3, rationale: 'Existing assessment' }
    const { renderPage, page, getRating } = await setup({ initialRating: stored })
    renderPage(`${page}/rating`)
    expect(await screen.findByRole('note')).toHaveTextContent(`This rating uses ${method}`)
    expect(screen.queryByRole('button', { name: 'Save' })).not.toBeInTheDocument()
    expect(screen.queryByRole('button', { name: 'Delete rating' })).not.toBeInTheDocument()
    expect(getRating()).toEqual(stored)
  })

  it('keeps the confirmation open after a deletion error and retries without leaving stale tree entries', async () => {
    const { renderPage, page, memberUrl, item, project } = await setup()
    server.use(http.delete(memberUrl, () => HttpResponse.json({ detail: 'failed' }, { status: 500 }), { once: true }))
    const { user } = renderPage(page)
    await user.click(await screen.findByRole('button', { name: 'Delete attack path' }))
    const dialog = await screen.findByRole('alertdialog')
    await user.click(within(dialog).getByRole('button', { name: 'Delete attack path' }))
    expect(await within(dialog).findByRole('alert')).toHaveTextContent('could not be deleted')
    await user.click(within(dialog).getByRole('button', { name: 'Delete attack path' }))
    expect(await screen.findByRole('heading', { name: `${item.name}, Item ${item.display_id}` })).toBeInTheDocument()
    expect(screen.getByTestId('location')).toHaveTextContent(`/projects/${project.id}/items/${item.id}`)
    expect(screen.queryByRole('link', { name: /AP-100 Diagnostic exploit/ })).not.toBeInTheDocument()
  })

  it('shows the number of linked threat scenarios on the Relations tab before it is opened', async () => {
    const { renderPage, page, item } = await setup()
    const inItem = `${baseUrl}/api/v1/item-definitions/${item.id}`
    server.use(
      http.get(`${inItem}/threat-scenarios`, () => HttpResponse.json([{ id: 'ts-1', item_definition_id: item.id, display_id: 'TS-1', version: 1, title: 'Spoofing' }])),
      http.get(`${inItem}/threat-attack-path-links`, () => HttpResponse.json([{ id: 'link-1', threat_scenario_id: 'ts-1', attack_path_id: 'path-1' }])),
    )
    renderPage(page)
    expect(await screen.findByRole('link', { name: /^Relations\s*1/ })).toBeInTheDocument()
  })

  it('shows viewers disabled forms without delete or create actions', async () => {
    const { renderPage, page } = await setup({ readOnly: true })
    renderPage(page)
    expect(await screen.findByLabelText(/Name/)).toBeDisabled()
    expect(screen.getAllByRole('button', { name: 'Read-only' })).toHaveLength(2)
    expect(screen.getAllByRole('button', { name: 'Read-only' })[0]).toHaveAccessibleDescription('You need edit access to save changes.')
    expect(screen.queryByRole('button', { name: 'Delete attack path' })).not.toBeInTheDocument()
    expect(screen.getByRole('button', { name: /New/ })).toBeDisabled()
  })
})
