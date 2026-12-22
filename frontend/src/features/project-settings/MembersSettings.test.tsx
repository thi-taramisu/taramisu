import { notifications } from '@/test/notifications'
import { screen, within } from '@testing-library/react'
import { afterEach, expect, it, vi } from 'vitest'
import { renderApp } from '@/test/renderApp'
import { storeLogin } from '@/test/login'
import { createProjectApi } from '@/api/projects'
import { createApiClient } from '@/api/client'
import { createMockProjectApi } from '@/test/mocks/mockProjectApi'
import { mockProjects } from '@/test/mocks/data/projects'
import type { Member } from '@/api/projectMembers'

const project = 'f600ef8a-b578-4310-92ba-bf5aef6bba65'
const path = `/api/v1/projects/${project}/members`
const owner: Member = { id: 'owner', version: 1, user_id: 'me', email: 'alex@example.com', role: 'OWNER', type: 'user', assigned_at: '2026-11-27T10:00:00Z' }
const group: Member = { id: 'assignment', version: 3, group_id: 'group', name: 'Team', role: 'OWNER', type: 'group', assigned_at: owner.assigned_at }

function open(role: Member['role'], respond?: (req: Request) => Promise<Response>, userId: string | null = 'me') {
  storeLogin({ accessToken: 'test', expiresAt: Date.now() + 60000 }, userId ?? undefined)
  vi.stubGlobal('fetch', async (req: Request) => {
    return respond ? respond(req) : Response.json([{ ...owner, role }, group])
  })
  const projects = createMockProjectApi([{ ...mockProjects[0], id: project, role }])
  return renderApp(`/projects/${project}/settings/members`, undefined, projects, { initialTokens: undefined })
}

afterEach(() => { vi.unstubAllGlobals() })

it('adds a directory group and reloads the server assignments while protecting the last user owner', async () => {
  let submitted: unknown
  const { user } = open('OWNER', async (req) => {
    if (new URL(req.url).pathname === '/api/v1/groups') return Response.json([{ group_id: 'group', name: 'Team' }])
    expect(new URL(req.url).pathname).toBe(path)
    if (req.method === 'POST') {
      submitted = await req.json()
      return Response.json(group, { status: 201 })
    }
    return Response.json(submitted ? [owner, group] : [owner])
  })
  await user.click(await screen.findByRole('button', { name: 'Add member' }))
  const dialog = within(screen.getByRole('dialog'))
  await user.click(dialog.getByRole('checkbox'))
  await user.selectOptions(dialog.getByRole('combobox', { name: 'Select a group' }), await dialog.findByRole('option', { name: 'Team' }))
  await user.selectOptions(dialog.getByLabelText('Role'), 'OWNER')
  await user.click(dialog.getByRole('button', { name: 'Save' }))
  expect(await screen.findByRole('cell', { name: 'Group · Team' })).toBeVisible()
  expect(await notifications().findByText('“Group · Team” added')).toBeVisible()
  expect(submitted).toEqual({ group_id: 'group', role: 'OWNER' })
  expect(screen.getByLabelText('Remove alex@example.com')).toBeDisabled()
  expect(screen.getByLabelText('Remove Group · Team')).toBeEnabled()
})

it('labels unavailable principals and lets the owner select them for removal', async () => {
  open('OWNER', async () => Response.json([
    owner,
    { ...owner, id: 'disabled', role: 'EDITOR', email: 'lee@example.com', directory_status: 'deactivated' },
    { ...owner, id: 'deleted', role: 'VIEWER', email: undefined, directory_status: 'deleted' },
    { ...group, directory_status: 'deleted' },
  ]))
  for (const [label, status] of [['User account', 'Deleted'], ['Group', 'Deleted'], ['lee@example.com', 'Deactivated']]) {
    const row = await screen.findByRole('row', { name: new RegExp(label) })
    const [memberCell] = within(row).getAllByRole('cell')
    expect(within(memberCell).getByText(label)).toBeVisible()
    expect(within(memberCell).getByText(status)).toBeVisible()
    expect(screen.getByLabelText(`Remove ${label}`)).toBeEnabled()
  }
})

it('keeps a group that no longer grants access visible until the owner removes it', async () => {
  const writes: string[] = []
  const { user } = open('OWNER', async (req) => {
    if (req.method === 'GET') return Response.json(writes.length ? [owner] : [owner, { ...group, directory_status: 'unassignable' }])
    writes.push(`${req.method} ${new URL(req.url).pathname}`)
    return new Response(null, { status: 204 })
  })
  const row = await screen.findByRole('row', { name: /Group · Team/ })
  expect(within(row).getByText('No longer grants access')).toBeVisible()
  expect(writes).toEqual([])
  await user.click(within(row).getByLabelText('Remove Group · Team'))
  await user.click(within(screen.getByRole('dialog')).getByRole('button', { name: 'Remove' }))
  await vi.waitFor(() => expect(screen.queryByText('Group · Team')).toBeNull())
  expect(writes).toEqual([`DELETE ${path}/assignment`])
})

it('allows a viewer to remove only their own assignment', async () => {
  open('VIEWER', async (req) => Response.json(new URL(req.url).pathname === '/api/v1/me'
    ? { id: 'me' } : [{ ...owner, role: 'VIEWER' }, group]), null)
  expect(await screen.findByLabelText('Remove alex@example.com')).toBeEnabled()
  expect(screen.getByLabelText('Remove Group · Team')).toBeDisabled()
  expect(screen.getByLabelText('Role for alex@example.com')).toBeDisabled()
  expect(screen.queryByRole('button', { name: 'Add member' })).toBeNull()
})

it('changes and removes the selected assignment by its membership ID', async () => {
  let members = [owner, group]
  const writes: string[] = []
  const { user } = open('OWNER', async (req) => {
    if (req.method === 'GET') return Response.json(members)
    writes.push(`${req.method} ${new URL(req.url).pathname} ${req.headers.get('If-Match')}`)
    if (req.method === 'PATCH') {
      const { role } = await req.json()
      members = [owner, { ...group, role, version: 4 }]
      return Response.json(members[1])
    }
    members = [owner]
    return new Response(null, { status: 204 })
  })
  await user.selectOptions(await screen.findByLabelText('Role for Group · Team'), 'EDITOR')
  await screen.findByDisplayValue('Editor')
  expect(await notifications().findByText('Role for “Group · Team” updated')).toBeVisible()
  await user.click(screen.getByLabelText('Remove Group · Team'))
  await user.click(within(screen.getByRole('dialog')).getByRole('button', { name: 'Remove' }))
  await vi.waitFor(() => expect(screen.queryByRole('cell', { name: 'Group · Team' })).toBeNull())
  expect(await notifications().findByText('“Group · Team” removed')).toBeVisible()
  expect(writes).toEqual([`PATCH ${path}/assignment "3"`, `DELETE ${path}/assignment "4"`])
})

it('shows the member lookup error when an owner removes someone else', async () => {
  let removed = false
  const { user } = open('OWNER', async (req) => {
    if (req.method === 'DELETE') {
      removed = true
      return new Response(null, { status: 204 })
    }
    return removed ? Response.json({ detail: 'Members unavailable' }, { status: 404 }) : Response.json([owner, group])
  })
  await user.click(await screen.findByLabelText('Remove Group · Team'))
  await user.click(within(screen.getByRole('dialog')).getByRole('button', { name: 'Remove' }))
  expect(await screen.findByRole('alert')).toHaveTextContent('Members unavailable')
  expect(screen.getByTestId('location')).toHaveTextContent(`/projects/${project}/settings/members`)
})

it('keeps the email form open when the directory rejects the user', async () => {
  let submitted: unknown
  const { user } = open('OWNER', async (req) => {
    if (req.method === 'GET') return Response.json([owner])
    submitted = await req.json()
    return Response.json({ detail: '', title: 'User not found' }, { status: 404 })
  })
  await user.click(await screen.findByRole('button', { name: 'Add member' }))
  const dialog = within(screen.getByRole('dialog'))
  await user.type(dialog.getByLabelText('Email'), 'lee@example.com')
  await user.click(dialog.getByRole('button', { name: 'Save' }))
  expect(await dialog.findByRole('alert')).toHaveTextContent('User not found')
  expect(submitted).toEqual({ email: 'lee@example.com', role: 'VIEWER' })
  await user.clear(dialog.getByLabelText('Email'))
  expect(dialog.queryByRole('alert')).toBeNull()
})

it('identifies the selected user when two assignments share an email', async () => {
  const other = { ...owner, id: 'other-assignment', user_id: 'other-user', role: 'EDITOR' }
  const namesake = { ...owner, id: 'third-assignment', email: undefined, name: 'alex@example.com (other-assignment)' }
  const { user } = open('OWNER', async () => Response.json([owner, other, namesake]))
  await user.click(await screen.findByLabelText('Remove alex@example.com (other-assignment)'))
  expect(screen.getByRole('dialog')).toHaveTextContent('alex@example.com (other-assignment)')
})

it('opens members for the project selected in the backend project list', async () => {
  storeLogin({ accessToken: 'test', expiresAt: Date.now() + 60000 }, 'me')
  const lighting = { id: project, name: 'Lighting', role: 'OWNER', created_at: owner.assigned_at }
  vi.stubGlobal('fetch', async (req: Request) => {
    const pathname = new URL(req.url).pathname
    if (pathname === '/api/v1/projects') return Response.json([lighting])
    if (pathname === `/api/v1/projects/${project}`) return Response.json(lighting)
    if (pathname === path) return Response.json([owner])
    return new Response(null, { status: 404 })
  })
  const projects = createProjectApi(createApiClient({ baseUrl: 'http://api.test' }))
  const { user } = renderApp('/projects', undefined, projects, { initialTokens: undefined })
  await user.click(await screen.findByRole('link', { name: 'Lighting' }))
  await user.click(await screen.findByRole('link', { name: 'Settings' }))
  await user.click(await screen.findByRole('link', { name: 'Members' }))
  expect(await screen.findByRole('cell', { name: owner.email })).toBeVisible()
  expect(screen.getByTestId('location')).toHaveTextContent(`/projects/${project}/settings/members`)
})

it.each([
  { retained: true, detailsStatus: 200, membersStatus: 200 },
  { retained: false, detailsStatus: 404, membersStatus: 404 },
  { retained: false, detailsStatus: 503, membersStatus: 404 },
  { retained: false, detailsStatus: 503, membersStatus: 503 },
])('checks access after removal (details $detailsStatus, members $membersStatus)', async ({ retained, detailsStatus, membersStatus }) => {
  let retryDetails = false
  let left = false
  const projectData = { id: project, name: 'Lighting', role: 'VIEWER', created_at: owner.assigned_at }
  storeLogin({ accessToken: 'test', expiresAt: Date.now() + 60000 }, 'me')
  vi.stubGlobal('fetch', async (req: Request) => {
    if (req.method === 'DELETE') {
      left = true
      return new Response(null, { status: 204 })
    }
    const pathname = new URL(req.url).pathname
    if (pathname === '/api/v1/projects') return Response.json(retained ? [projectData] : [])
    if (left && !retained) {
      const status = pathname === path ? membersStatus : retryDetails ? 404 : detailsStatus
      return Response.json({ detail: pathname === path ? 'Member lookup failed' : 'Project lookup failed' }, { status })
    }
    if (pathname === path) return Response.json(left ? [group] : [{ ...owner, role: 'VIEWER' }, group])
    return Response.json(projectData)
  })
  const projects = createProjectApi(createApiClient({ baseUrl: 'http://api.test' }))
  const route = `/projects/${project}/settings/members`
  const { user } = renderApp(route, undefined, projects, { initialTokens: undefined })
  await user.click(await screen.findByLabelText('Remove alex@example.com'))
  await user.click(within(screen.getByRole('dialog')).getByRole('button', { name: 'Remove' }))
  if (detailsStatus === 503 && membersStatus === 503) {
    const projectError = await screen.findByText('Project lookup failed')
    retryDetails = true
    await user.click(within(projectError).getByRole('button', { name: 'Retry' }))
  }
  await vi.waitFor(() => expect(screen.queryByLabelText('Remove alex@example.com')).toBeNull())
  await vi.waitFor(() => expect(screen.getByTestId('location').textContent).toBe(retained ? route : '/projects'))
  expect(Boolean(screen.queryByRole('cell', { name: 'Group · Team' }))).toBe(retained)
})

it('keeps cached rows during a failed refresh and retries without repeating the edit', async () => {
  let writes = 0
  let fail = true
  const { user } = open('OWNER', async (req) => {
    if (req.method === 'PATCH') {
      writes++
      return Response.json({ ...group, role: 'EDITOR' })
    }
    if (writes && fail) return Response.json({ detail: 'Refresh unavailable' }, { status: 503 })
    return Response.json([owner, writes ? { ...group, role: 'EDITOR' } : group])
  })
  await user.selectOptions(await screen.findByLabelText('Role for Group · Team'), 'EDITOR')
  expect(await screen.findByRole('alert')).toHaveTextContent('Refresh unavailable')
  expect(screen.getByRole('cell', { name: 'Group · Team' })).toBeVisible()
  expect(await screen.findByText('Membership change saved.')).toBeVisible()
  fail = false
  await user.click(screen.getByRole('button', { name: 'Retry' }))
  expect(await screen.findByDisplayValue('Editor')).toBeVisible()
  expect(writes).toBe(1)
})

it('disables cached groups after a directory error and reloads them on retry', async () => {
  let attempts = 0
  const { user } = open('OWNER', async (req) => {
    if (new URL(req.url).pathname !== '/api/v1/groups') return Response.json([owner])
    attempts++
    if (attempts === 2) return Response.json({ title: 'Directory unavailable' }, { status: 503 })
    return Response.json([{ group_id: 'group', name: attempts === 1 ? 'Old team' : 'New team' }])
  })
  await user.click(await screen.findByRole('button', { name: 'Add member' }))
  const dialog = within(screen.getByRole('dialog'))
  const toggle = dialog.getByRole('checkbox')
  await user.click(toggle)
  await dialog.findByRole('option', { name: 'Old team' })
  await user.click(toggle)
  await user.click(toggle)
  expect(await dialog.findByRole('alert')).toHaveTextContent('Directory unavailable')
  expect(dialog.queryByRole('option', { name: 'Old team' })).toBeNull()
  expect(dialog.getByRole('button', { name: 'Save' })).toBeDisabled()
  await user.click(dialog.getByRole('button', { name: 'Retry' }))
  expect(await dialog.findByRole('option', { name: 'New team' })).toBeInTheDocument()
})

it.each(['Escape', 'Close'])('allows %s to dismiss Add member after a background refresh fails', async (dismiss) => {
  let unavailable = false
  const { user } = open('OWNER', async () => unavailable
    ? Response.json({ detail: 'Member refresh unavailable' }, { status: 503 })
    : Response.json([owner]))
  await user.click(await screen.findByRole('button', { name: 'Add member' }))
  unavailable = true
  window.dispatchEvent(new Event('visibilitychange'))
  const dialog = within(screen.getByRole('dialog'))
  await vi.waitFor(() => expect(dialog.getByLabelText('Email')).toBeDisabled())
  if (dismiss === 'Escape') await user.keyboard('{Escape}')
  else await user.click(dialog.getByRole('button', { name: 'Close' }))
  expect(await screen.findByRole('button', { name: 'Retry' })).toBeVisible()
  expect(screen.queryByRole('dialog')).toBeNull()
})

it('shows a stale role change error and reloads the current assignment without repeating the write', async () => {
  let writes = 0
  const { user } = open('OWNER', async (req) => {
    if (req.method === 'PATCH') {
      writes++
      return Response.json({ detail: 'Assignment changed' }, { status: 412 })
    }
    return Response.json([owner, writes ? { ...group, version: 4, role: 'VIEWER' } : group])
  })
  await user.selectOptions(await screen.findByLabelText('Role for Group · Team'), 'EDITOR')
  expect(await screen.findByRole('alert')).toHaveTextContent('Assignment changed')
  expect(screen.getByLabelText('Role for Group · Team')).toHaveValue('VIEWER')
  expect(writes).toBe(1)
})
