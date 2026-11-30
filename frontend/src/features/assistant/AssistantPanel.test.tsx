import { QueryClient, QueryClientProvider } from '@tanstack/react-query'
import { fireEvent, render, screen, waitFor } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { http, HttpResponse } from 'msw'
import { setupServer } from 'msw/node'
import { afterAll, afterEach, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest'
import { MemoryRouter } from 'react-router-dom'
import { ApiProvider } from '../../api/ApiProvider'
import { createApiClient } from '../../api/client'
import { createMockItemApi } from '../../api/mocks/mockItemApi'
import { AuthContext, defaultAuthContext, type AuthContextValue } from '../../auth/useAuth'
import { AssistantPanel } from './AssistantPanel'

const baseUrl = 'http://api.test'
const projectA = { id: '11111111-1111-4111-8111-111111111111', name: 'Demo ECU', role: 'OWNER', created_at: '2026-11-11T00:00:00Z' }
const projectB = { id: '22222222-2222-4222-8222-222222222222', name: 'Gateway', role: 'VIEWER', created_at: '2026-11-11T00:00:00Z' }
const server = setupServer()

beforeAll(() => server.listen({ onUnhandledRequest: 'error' }))
beforeEach(() => {
  server.use(http.get(`${baseUrl}/api/v1/projects`, () => HttpResponse.json([projectA, projectB])))
})
afterEach(() => server.resetHandlers())
afterAll(() => server.close())

const signedIn: AuthContextValue = { ...defaultAuthContext, status: 'authenticated', accessToken: 'token' }
const account = (sub: string): AuthContextValue => ({ ...signedIn, user: { sub, name: sub, email: `${sub}@example.test` } })

function panel(queryClient: QueryClient, auth: AuthContextValue, onClose = () => {}) {
  return (
    <QueryClientProvider client={queryClient}>
      <AuthContext.Provider value={auth}>
        <ApiProvider api={{ client: createApiClient({ baseUrl }), ...createMockItemApi() }}>
          <MemoryRouter initialEntries={['/projects/headlamp']}>
            <AssistantPanel open onClose={onClose} />
          </MemoryRouter>
        </ApiProvider>
      </AuthContext.Provider>
    </QueryClientProvider>
  )
}

function renderPanel(onClose = () => {}, auth = signedIn) {
  render(panel(new QueryClient({ defaultOptions: { queries: { retry: false } } }), auth, onClose))
  return userEvent.setup()
}

/** The panel is ready once the projects are loaded and a project is active. */
async function waitUntilReady() {
  await waitFor(() => expect(screen.getByRole('textbox', { name: 'Message to the assistant' })).toBeEnabled())
}

describe('AssistantPanel', () => {
  it('asks the assistant about the first project and shows the answer with the tools used', async () => {
    const requests: { projectId: string; body: unknown }[] = []
    server.use(
      http.post(`${baseUrl}/api/v1/projects/:projectId/assistant`, async ({ params, request }) => {
        requests.push({ projectId: String(params.projectId), body: await request.json() })
        return HttpResponse.json({
          answer: 'Demo ECU has one item.',
          tools_used: ['get_project', 'list_item_definitions', 'list_item_definitions'],
          usage: { input_tokens: 1240, output_tokens: 180 },
        })
      }),
    )
    const user = renderPanel()

    await waitUntilReady()
    await user.type(screen.getByRole('textbox', { name: 'Message to the assistant' }), 'Which items?{Enter}')

    expect(await screen.findByText('Demo ECU has one item.')).toBeInTheDocument()
    expect(screen.getByText('Demo ECU')).toBeInTheDocument()
    // Plain names instead of tool names, each once, and the tokens of the question.
    expect(screen.getByText('Read: project, item definitions · 1,240 tokens in / 180 out')).toBeInTheDocument()
    expect(screen.getByText('Which items?')).toBeInTheDocument()
    expect(requests).toEqual([{ projectId: projectA.id, body: { messages: [{ role: 'user', content: 'Which items?' }] } }])
  })

  it('shows a tool without a plain name as project data, not by its function name', async () => {
    server.use(
      http.post(`${baseUrl}/api/v1/projects/:projectId/assistant`, () =>
        HttpResponse.json({ answer: 'ok', tools_used: ['get_project', 'list_risks'], usage: { input_tokens: 0, output_tokens: 0 } }),
      ),
    )
    const user = renderPanel()
    await waitUntilReady()

    await user.type(screen.getByRole('textbox', { name: 'Message to the assistant' }), 'Hi{Enter}')

    expect(await screen.findByText('Read: project, project data')).toBeInTheDocument()
    expect(screen.queryByText(/list_risks/)).not.toBeInTheDocument()
  })

  it('sends the conversation so far with a follow-up question', async () => {
    const bodies: unknown[] = []
    server.use(
      http.post(`${baseUrl}/api/v1/projects/:projectId/assistant`, async ({ request }) => {
        bodies.push(await request.json())
        return HttpResponse.json({ answer: `Answer ${bodies.length}`, tools_used: [], usage: { input_tokens: 0, output_tokens: 0 } })
      }),
    )
    const user = renderPanel()
    const input = await screen.findByRole('textbox', { name: 'Message to the assistant' })
    await waitUntilReady()

    await user.type(input, 'First{Enter}')
    await screen.findByText('Answer 1')
    await user.type(input, 'Second{Enter}')
    await screen.findByText('Answer 2')

    expect(bodies[1]).toEqual({
      messages: [
        { role: 'user', content: 'First' },
        { role: 'assistant', content: 'Answer 1' },
        { role: 'user', content: 'Second' },
      ],
    })
  })

  it.each([
    [503, 'The assistant is not available right now.'],
    [429, 'The assistant is busy. Try again in a few seconds.'],
  ])('explains a %i response', async (status, text) => {
    server.use(
      http.post(`${baseUrl}/api/v1/projects/:projectId/assistant`, () =>
        HttpResponse.json({ title: 'Error', status, detail: 'from server' }, { status }),
      ),
    )
    const user = renderPanel()
    await waitUntilReady()

    await user.type(screen.getByRole('textbox', { name: 'Message to the assistant' }), 'Hi{Enter}')

    expect(await screen.findByRole('alert')).toHaveTextContent(text)
  })

  it('puts a question that failed back into the input and does not send it twice', async () => {
    const bodies: unknown[] = []
    server.use(
      http.post(`${baseUrl}/api/v1/projects/:projectId/assistant`, async ({ request }) => {
        bodies.push(await request.json())
        if (bodies.length === 1) return HttpResponse.json({ title: 'Error', status: 503, detail: 'from server' }, { status: 503 })
        return HttpResponse.json({ answer: 'ok', tools_used: [], usage: { input_tokens: 0, output_tokens: 0 } })
      }),
    )
    const user = renderPanel()
    await waitUntilReady()
    const input = screen.getByRole('textbox', { name: 'Message to the assistant' })

    await user.type(input, 'Which items?{Enter}')
    await screen.findByRole('alert')

    expect(input).toHaveValue('Which items?')
    await user.click(screen.getByRole('button', { name: 'Send' }))
    await screen.findByText('ok')
    expect(bodies[1]).toEqual({ messages: [{ role: 'user', content: 'Which items?' }] })
    expect(screen.queryByRole('alert')).not.toBeInTheDocument()
  })

  it('does not send while an IME composition is open', async () => {
    let requests = 0
    server.use(
      http.post(`${baseUrl}/api/v1/projects/:projectId/assistant`, () => {
        requests++
        return HttpResponse.json({ answer: 'ok', tools_used: [], usage: { input_tokens: 0, output_tokens: 0 } })
      }),
    )
    const user = renderPanel()
    await waitUntilReady()
    const input = screen.getByRole('textbox', { name: 'Message to the assistant' })
    await user.type(input, 'こんにちは')

    fireEvent.keyDown(input, { key: 'Enter', isComposing: true })
    expect(input).toHaveValue('こんにちは')
    expect(requests).toBe(0)

    fireEvent.keyDown(input, { key: 'Enter' })
    await screen.findByText('ok')
    expect(requests).toBe(1)
  })

  it('loads the projects again for another user instead of using the cached list', async () => {
    const projectIds: string[] = []
    server.use(
      http.get(`${baseUrl}/api/v1/projects`, () => HttpResponse.json([projectA])),
      http.post(`${baseUrl}/api/v1/projects/:projectId/assistant`, ({ params }) => {
        projectIds.push(String(params.projectId))
        return HttpResponse.json({ answer: 'ok', tools_used: [], usage: { input_tokens: 0, output_tokens: 0 } })
      }),
    )
    const queryClient = new QueryClient({ defaultOptions: { queries: { retry: false } } })
    const { rerender } = render(panel(queryClient, account('alice')))
    await waitUntilReady()

    server.use(http.get(`${baseUrl}/api/v1/projects`, () => HttpResponse.json([projectB])))
    rerender(panel(queryClient, account('bob')))
    await waitUntilReady()
    await userEvent.setup().type(screen.getByRole('textbox', { name: 'Message to the assistant' }), 'Hi{Enter}')

    await screen.findByText('ok')
    expect(projectIds).toEqual([projectB.id])
  })

  it('cannot send without a project', async () => {
    server.use(http.get(`${baseUrl}/api/v1/projects`, () => HttpResponse.json([])))
    renderPanel()

    expect(await screen.findByText('You have no projects in the database yet.')).toBeInTheDocument()
    expect(screen.getByRole('textbox', { name: 'Message to the assistant' })).toBeDisabled()
    expect(screen.getByRole('button', { name: 'Send' })).toBeDisabled()
  })

  it('asks to sign in instead of loading projects when signed out', async () => {
    let projectRequests = 0
    server.use(http.get(`${baseUrl}/api/v1/projects`, () => { projectRequests++; return HttpResponse.json([]) }))
    const signIn = vi.fn<AuthContextValue['signIn']>(async () => {})
    const user = renderPanel(() => {}, { ...defaultAuthContext, signIn })

    await user.click(screen.getByRole('button', { name: 'Sign in' }))

    expect(signIn).toHaveBeenCalledWith('/projects/headlamp')
    expect(screen.getByRole('textbox', { name: 'Message to the assistant' })).toBeDisabled()
    expect(projectRequests).toBe(0)
  })

  it('closes', async () => {
    const onClose = vi.fn<() => void>()
    const user = renderPanel(onClose)

    await user.click(screen.getByRole('button', { name: 'Close assistant' }))

    expect(onClose).toHaveBeenCalledOnce()
  })
})
