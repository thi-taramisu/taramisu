import { QueryClient, QueryClientProvider } from '@tanstack/react-query'
import { render, screen, waitFor, within } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { http, HttpResponse } from 'msw'
import { setupServer } from 'msw/node'
import { afterAll, afterEach, beforeAll, beforeEach, describe, expect, it } from 'vitest'
import { MemoryRouter, Route, Routes } from 'react-router-dom'
import { ApiProvider } from '../../api/ApiProvider'
import { createApiClient } from '../../api/client'
import { createMockItemApi } from '@/test/mocks/mockItemApi'
import { setupDockedWorkspace } from '@/test/dockedWorkspace'
import { AuthContext, defaultAuthContext, type AuthContextValue } from '../../auth/useAuth'
import { AssistantProvider } from '../assistant/AssistantProvider'
import { WorkspaceLayout } from './WorkspaceLayout'

const baseUrl = 'http://api.test'
const statusUrl = `${baseUrl}/api/v1/assistant`
const server = setupServer()

beforeAll(() => server.listen({ onUnhandledFrame: 'error' }))
beforeEach(() => {
  localStorage.clear()
})
afterEach(() => server.resetHandlers())
afterAll(() => server.close())

const signedIn: AuthContextValue = { ...defaultAuthContext, status: 'authenticated', accessToken: 'token' }

function renderWorkspace(auth = signedIn, services = createMockItemApi()) {
  const queryClient = new QueryClient({ defaultOptions: { queries: { retry: false } } })
  render(
    <QueryClientProvider client={queryClient}>
      <AuthContext.Provider value={auth}>
        <ApiProvider api={{ client: createApiClient({ baseUrl }), ...services }}>
          <MemoryRouter initialEntries={['/projects/headlamp']}>
            <AssistantProvider>
              <Routes>
                <Route path="/projects/:projectId" element={<WorkspaceLayout />} />
              </Routes>
            </AssistantProvider>
          </MemoryRouter>
        </ApiProvider>
      </AuthContext.Provider>
    </QueryClientProvider>,
  )
}

/** Waits until the workspace has loaded its project, so a missing button is not just a slow render. */
async function waitForWorkspace() {
  await screen.findByRole('navigation', { name: 'Project elements' })
}

// The assistant is behind the backend flag ASSISTANT_ENABLED (#393): the workspace shows it only when the API says so.
describe('WorkspaceLayout assistant', () => {
  setupDockedWorkspace()

  it('shows the assistant when the API reports it as enabled', async () => {
    server.use(http.get(statusUrl, () => HttpResponse.json({ enabled: true })))
    renderWorkspace()

    const user = userEvent.setup()
    const ai = await screen.findByRole('tab', { name: 'AI' })
    expect(screen.getByRole('tab', { name: 'Attachments' })).toHaveAttribute('aria-selected', 'true')
    await user.click(ai)
    expect(screen.getByRole('button', { name: 'What is this project about?' })).toBeVisible()
    await user.click(screen.getByRole('tab', { name: 'Guidance' }))
    expect(screen.getByText('No guidance available yet.')).toBeVisible()
    await user.click(screen.getByRole('button', { name: 'Close sidebar' }))
    expect(screen.queryByRole('tablist')).toBeNull()
    await user.click(screen.getByRole('button', { name: 'Element details' }))
    expect(screen.getByRole('tab', { name: 'Guidance' })).toHaveAttribute('aria-selected', 'true')
  })

  it('opens AI from Ask whether element details are open or collapsed', async () => {
    server.use(http.get(statusUrl, () => HttpResponse.json({ enabled: true })))
    renderWorkspace()
    const user = userEvent.setup()
    const ask = await screen.findByRole('button', { name: 'Ask the assistant' })
    const details = screen.getByRole('button', { name: 'Element details' })

    await user.click(ask)
    expect(screen.getByRole('tab', { name: 'AI' })).toHaveAttribute('aria-selected', 'true')
    expect(ask).toHaveAttribute('aria-pressed', 'true')
    await user.click(screen.getByRole('tab', { name: 'Guidance' }))
    expect(ask).toHaveAttribute('aria-pressed', 'false')
    await user.click(details)
    await user.click(ask)
    expect(screen.getByRole('tab', { name: 'AI' })).toHaveAttribute('aria-selected', 'true')
    await user.click(ask)
    expect(details).toHaveAttribute('aria-expanded', 'false')
  })

  it('hides the assistant when the API reports it as disabled, even if the panel was left open', async () => {
    localStorage.setItem('taramisu.workspace.sidebar.open', '1')
    let asked = false
    server.use(http.get(statusUrl, () => {
      asked = true
      return HttpResponse.json({ enabled: false })
    }))
    renderWorkspace()

    await waitForWorkspace()
    await waitFor(() => expect(asked).toBe(true))
    expect(screen.getByRole('tab', { name: 'Attachments' })).toBeVisible()
    expect(screen.getByRole('tab', { name: 'Guidance' })).toBeVisible()
    expect(screen.queryByRole('tab', { name: 'AI' })).not.toBeInTheDocument()
    expect(screen.queryByRole('button', { name: 'Ask the assistant' })).not.toBeInTheDocument()
    expect(screen.queryByRole('complementary', { name: 'Assistant' })).not.toBeInTheDocument()
  })

  it('hides the assistant when the status cannot be loaded', async () => {
    let asked = false
    server.use(http.get(statusUrl, () => {
      asked = true
      return HttpResponse.json({ detail: 'internal server error' }, { status: 500 })
    }))
    renderWorkspace()

    await waitForWorkspace()
    await waitFor(() => expect(asked).toBe(true))
    expect(screen.getByRole('tab', { name: 'Attachments' })).toBeVisible()
    expect(screen.getByRole('tab', { name: 'Guidance' })).toBeVisible()
    expect(screen.queryByRole('tab', { name: 'AI' })).not.toBeInTheDocument()
  })

  it('hides the assistant without asking the API when nobody is signed in', async () => {
    renderWorkspace({ ...defaultAuthContext, status: 'unauthenticated' })

    await waitForWorkspace()
    expect(screen.queryByRole('tab', { name: 'AI' })).not.toBeInTheDocument()
  })
})

describe('Workspace project role', () => {
  it.each([
    { role: 'VIEWER', label: 'Viewer', archived: false, description: 'You can view this project and its analysis.' },
    { role: 'EDITOR', label: 'Editor', archived: false, description: 'You can view this project and edit its analysis.' },
    { role: 'OWNER', label: 'Owner', archived: true, description: 'This project is archived. Its analysis is read-only.' },
  ] as const)('explains $label access with archived=$archived', async ({ role, label, archived, description }) => {
    server.use(http.get(statusUrl, () => HttpResponse.json({ enabled: false })))
    const services = createMockItemApi()
    const get = services.projects.get
    services.projects.get = async (...args) => ({ ...await get(...args), role, archived })
    renderWorkspace(signedIn, services)
    const user = userEvent.setup()
    const roleLabel = `Your project role: ${label}`
    const trigger = await screen.findByRole('button', { name: roleLabel })
    trigger.focus()
    await user.keyboard('{Enter}')
    const explanation = within(await screen.findByRole('dialog', { name: roleLabel }))
    expect(explanation.getByText(description)).toBeVisible()
    expect(explanation.getByText(/Project roles apply to the whole project/)).toBeVisible()
    const create = screen.getByRole<HTMLButtonElement>('button', { name: 'New' })
    expect(create.disabled).toBe(role === 'VIEWER' || archived)
    await user.keyboard('{Escape}')
    expect(trigger).toHaveFocus()
  })
})
