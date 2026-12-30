import type { ReactNode } from 'react'
import { QueryClient, QueryClientProvider } from '@tanstack/react-query'
import { fireEvent, render, screen, waitFor, within } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { http, HttpResponse } from 'msw'
import { setupServer } from 'msw/node'
import { afterAll, afterEach, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest'
import { MemoryRouter, Route, Routes } from 'react-router-dom'
import { ApiProvider } from '../../api/ApiProvider'
import { createApiClient } from '../../api/client'
import { createMockItemApi } from '@/test/mocks/mockItemApi'
import { setupDockedWorkspace } from '@/test/dockedWorkspace'
import { AuthContext, defaultAuthContext, type AuthContextValue } from '../../auth/useAuth'
import { ProjectListPage } from '../../pages/ProjectListPage'
import { WorkspaceLayout } from '../workspace/WorkspaceLayout'
import { AssistantPanel } from './AssistantPanel'
import { AssistantProvider } from './AssistantProvider'

const baseUrl = 'http://api.test'
const assistantUrl = `${baseUrl}/api/v1/assistant`
// Unhandled requests fail the test, so the panel cannot load a project list of its own.
const server = setupServer()

beforeAll(() => server.listen({ onUnhandledFrame: 'error' }))
afterEach(() => server.resetHandlers())
afterAll(() => server.close())

const signedIn: AuthContextValue = { ...defaultAuthContext, status: 'authenticated', accessToken: 'token' }

/** The app's providers around ui. Rendering the result again with another auth changes the session. */
function providers(path: string, ui: ReactNode) {
  const queryClient = new QueryClient({ defaultOptions: { queries: { retry: false } } })
  const api = { client: createApiClient({ baseUrl }), ...createMockItemApi() }
  return (auth: AuthContextValue) => (
    <QueryClientProvider client={queryClient}>
      <AuthContext.Provider value={auth}>
        <ApiProvider api={api}>
          <AssistantProvider>
            <MemoryRouter initialEntries={[path]}>{ui}</MemoryRouter>
          </AssistantProvider>
        </ApiProvider>
      </AuthContext.Provider>
    </QueryClientProvider>
  )
}

function renderAt(path: string, ui: ReactNode, auth: AuthContextValue) {
  render(providers(path, ui)(auth))
  return userEvent.setup()
}

function renderPanel(onClose = () => {}, auth = signedIn) {
  return renderAt('/projects/headlamp', <AssistantPanel open onClose={onClose} />, auth)
}

const noUsage = { input_tokens: 0, output_tokens: 0 }

/** The answer as the backend streams it: the events before it, such as steps, then the answer (#518). */
function answerStream(answer: object, before: [string, object][] = []) {
  const events: [string, object][] = [...before, ['answer', answer]]
  const text = events.map(([name, data]) => `event: ${name}\ndata: ${JSON.stringify(data)}\n\n`).join('')
  return new HttpResponse(text, { headers: { 'Content-Type': 'text/event-stream' } })
}

/** The panel as the workspace of the given project shows it. */
function projectPanel(projectId: string) {
  return <AssistantPanel open onClose={() => {}} projectId={projectId} />
}

/** Answers the questions with "Answer 1", "Answer 2" and so on and holds the second answer back until release() is called. */
function holdSecondAnswer() {
  let release: (() => void) | undefined
  const held = new Promise<void>((resolve) => {
    release = resolve
  })
  const bodies: unknown[] = []
  server.use(
    http.post(assistantUrl, async ({ request }) => {
      bodies.push(await request.json())
      const number = bodies.length
      if (number === 2) await held
      return answerStream({ answer: `Answer ${number}`, tools_used: [], usage: noUsage })
    }),
  )
  return { bodies, release: () => release?.() }
}

describe('AssistantPanel', () => {
  it('asks the assistant without choosing a project and shows the answer with the tools used', async () => {
    const bodies: unknown[] = []
    server.use(
      http.post(assistantUrl, async ({ request }) => {
        bodies.push(await request.json())
        return answerStream({
          answer: 'Demo ECU has one item.',
          tools_used: ['list_projects', 'get_project', 'list_item_definitions', 'list_item_definitions'],
          usage: { input_tokens: 1240, output_tokens: 180 },
        })
      }),
    )
    const user = renderPanel()

    await user.type(screen.getByRole('textbox', { name: 'Message to the assistant' }), 'Which items?{Enter}')

    expect(await screen.findByText('Demo ECU has one item.')).toBeInTheDocument()
    // Plain names instead of tool names, each once, and the tokens of the question.
    expect(screen.getByText('Read: project list, project, item definitions · 1,240 tokens in / 180 out')).toBeInTheDocument()
    expect(screen.getByText('Which items?')).toBeInTheDocument()
    expect(bodies).toEqual([{ messages: [{ role: 'user', content: 'Which items?' }] }])
  })

  it('names the records below an item definition that the assistant read', async () => {
    server.use(
      http.post(assistantUrl, () =>
        answerStream({
          answer: 'ok',
          tools_used: [
            'list_assets',
            'list_asset_cybersecurity_properties',
            'list_damage_scenarios',
            'list_impact_ratings',
            'list_damage_scenario_asset_properties',
          ],
          usage: { input_tokens: 0, output_tokens: 0 },
        }),
      ),
    )
    const user = renderPanel()

    await user.type(screen.getByRole('textbox', { name: 'Message to the assistant' }), 'Hi{Enter}')

    expect(
      await screen.findByText('Read: assets, cybersecurity properties, damage scenarios, impact ratings, damage scenario links'),
    ).toBeInTheDocument()
  })

  it('shows a tool without a plain name as project data, not by its function name', async () => {
    server.use(
      http.post(assistantUrl, () =>
        answerStream({ answer: 'ok', tools_used: ['get_project', 'list_risks'], usage: { input_tokens: 0, output_tokens: 0 } }),
      ),
    )
    const user = renderPanel()

    await user.type(screen.getByRole('textbox', { name: 'Message to the assistant' }), 'Hi{Enter}')

    expect(await screen.findByText('Read: project, project data')).toBeInTheDocument()
    expect(screen.queryByText(/list_risks/)).not.toBeInTheDocument()
  })

  it('sends the conversation so far with a follow-up question', async () => {
    const bodies: unknown[] = []
    server.use(
      http.post(assistantUrl, async ({ request }) => {
        bodies.push(await request.json())
        return answerStream({ answer: `Answer ${bodies.length}`, tools_used: [], usage: { input_tokens: 0, output_tokens: 0 } })
      }),
    )
    const user = renderPanel()
    const input = screen.getByRole('textbox', { name: 'Message to the assistant' })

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
      http.post(assistantUrl, () =>
        HttpResponse.json({ title: 'Error', status, detail: 'from server' }, { status }),
      ),
    )
    const user = renderPanel()

    await user.type(screen.getByRole('textbox', { name: 'Message to the assistant' }), 'Hi{Enter}')

    expect(await screen.findByRole('alert')).toHaveTextContent(text)
  })

  it('puts a question that failed back into the input and does not send it twice', async () => {
    const bodies: unknown[] = []
    server.use(
      http.post(assistantUrl, async ({ request }) => {
        bodies.push(await request.json())
        if (bodies.length === 1) return HttpResponse.json({ title: 'Error', status: 503, detail: 'from server' }, { status: 503 })
        return answerStream({ answer: 'ok', tools_used: [], usage: { input_tokens: 0, output_tokens: 0 } })
      }),
    )
    const user = renderPanel()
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
      http.post(assistantUrl, () => {
        requests++
        return answerStream({ answer: 'ok', tools_used: [], usage: { input_tokens: 0, output_tokens: 0 } })
      }),
    )
    const user = renderPanel()
    const input = screen.getByRole('textbox', { name: 'Message to the assistant' })
    await user.type(input, 'こんにちは')

    fireEvent.keyDown(input, { key: 'Enter', isComposing: true })
    expect(input).toHaveValue('こんにちは')
    expect(requests).toBe(0)

    fireEvent.keyDown(input, { key: 'Enter' })
    await screen.findByText('ok')
    expect(requests).toBe(1)
  })

  it('asks to sign in and cannot send when signed out', async () => {
    const signIn = vi.fn<AuthContextValue['signIn']>(async () => {})
    const user = renderPanel(() => {}, { ...defaultAuthContext, signIn })

    await user.click(screen.getByRole('button', { name: 'Sign in' }))

    expect(signIn).toHaveBeenCalledWith('/projects/headlamp')
    expect(screen.getByRole('textbox', { name: 'Message to the assistant' })).toBeDisabled()
    expect(screen.getByRole('button', { name: 'Send' })).toBeDisabled()
  })

  it('closes', async () => {
    const onClose = vi.fn<() => void>()
    const user = renderPanel(onClose)

    await user.click(screen.getByRole('button', { name: 'Close assistant' }))

    expect(onClose).toHaveBeenCalledOnce()
  })

  it('forgets the conversation and an answer that is on its way when the user signs out', async () => {
    // The conversation lives above the pages, so it does not end with them. Whoever signs in next in this browser
    // must not see it, and must not get the answer to a question of the user before.
    const { bodies, release } = holdSecondAnswer()
    const tree = providers('/projects/headlamp', <AssistantPanel open onClose={() => {}} />)
    const { rerender } = render(tree(signedIn))
    const user = userEvent.setup()
    const input = screen.getByRole('textbox', { name: 'Message to the assistant' })
    await user.type(input, 'First{Enter}')
    await screen.findByText('Answer 1')
    await user.type(input, 'Second{Enter}')
    await screen.findByText('Thinking…')

    rerender(tree(defaultAuthContext))

    await waitFor(() => expect(screen.queryByText('Answer 1')).not.toBeInTheDocument())
    expect(screen.queryByText('First')).not.toBeInTheDocument()
    expect(screen.queryByText('Second')).not.toBeInTheDocument()

    rerender(tree(signedIn))
    // The next session does not wait for the answer of the last one either.
    expect(screen.queryByText('Thinking…')).not.toBeInTheDocument()
    release()
    await user.type(input, 'Third{Enter}')
    await screen.findByText('Answer 3')

    expect(screen.queryByText('Answer 2')).not.toBeInTheDocument()
    expect(bodies[2]).toEqual({ messages: [{ role: 'user', content: 'Third' }] })
  })

  it('shows the steps while the question is answered and keeps them collapsed under the answer', async () => {
    const stream = heldStream()
    let accept: string | null = null
    server.use(
      http.post(assistantUrl, ({ request }) => {
        accept = request.headers.get('Accept')
        return stream.response
      }),
    )
    const user = renderPanel()

    await user.type(screen.getByRole('textbox', { name: 'Message to the assistant' }), 'Which items?{Enter}')
    stream.send('step_started', { step: 1, label: 'project details', record: 'Gateway ECU' })
    stream.send('step_finished', { step: 1, failed: true })
    stream.send('step_started', { step: 2, label: 'item definitions', record: 'Demo ECU' })

    // Live under the question: the failed step is marked, the running one says what it reads.
    const steps = await screen.findByRole('list', { name: 'Steps' })
    expect(await within(steps).findByText('Reading the item definitions of Demo ECU…')).toBeInTheDocument()
    expect(within(steps).getByText('Could not read the project details of Gateway ECU').closest('li')).toHaveClass('text-destructive')
    expect(screen.queryByText('Thinking…')).not.toBeInTheDocument()

    stream.send('step_finished', { step: 2, failed: false })
    expect(await screen.findByText('Thinking…')).toBeInTheDocument()
    stream.send('answer', { answer: 'Demo ECU has one item.', tools_used: ['list_item_definitions'], usage: noUsage })
    stream.close()

    expect(await screen.findByText('Demo ECU has one item.')).toBeInTheDocument()
    expect(accept).toBe('text/event-stream')
    // Under the answer the steps are collapsed until the user opens them.
    const summary = screen.getByText('2 steps, 1 failed')
    expect(screen.getByText('Read the item definitions of Demo ECU')).not.toBeVisible()
    await user.click(summary)
    expect(screen.getByText('Read the item definitions of Demo ECU')).toBeVisible()
  })

  it('puts the question back when the stream ends with an error after the first steps', async () => {
    const stream = heldStream()
    server.use(http.post(assistantUrl, () => stream.response))
    const user = renderPanel()

    await user.type(screen.getByRole('textbox', { name: 'Message to the assistant' }), 'Which items?{Enter}')
    stream.send('step_started', { step: 1, label: 'project list' })
    stream.send('step_finished', { step: 1, failed: false })
    stream.send('error', { title: 'Service Unavailable', status: 503, detail: 'the assistant is unavailable' })
    stream.close()

    expect(await screen.findByRole('alert')).toHaveTextContent('The assistant is not available right now.')
    expect(screen.getByRole('textbox', { name: 'Message to the assistant' })).toHaveValue('Which items?')
    expect(screen.queryByRole('list', { name: 'Steps' })).not.toBeInTheDocument()
  })

  it('cancels the question that is being answered when the user starts a new conversation', async () => {
    const stream = heldStream()
    let signal: AbortSignal | undefined
    server.use(
      http.post(assistantUrl, ({ request }) => {
        signal = request.signal
        return stream.response
      }),
    )
    const user = renderPanel()

    await user.type(screen.getByRole('textbox', { name: 'Message to the assistant' }), 'Which items?{Enter}')
    stream.send('step_started', { step: 1, label: 'project list' })
    await screen.findByText('Reading the project list…')
    await user.click(screen.getByRole('button', { name: 'New conversation' }))

    // The request ends, so the backend stops the question; its steps leave the panel.
    await waitFor(() => expect(signal?.aborted).toBe(true))
    expect(screen.queryByText('Reading the project list…')).not.toBeInTheDocument()
    expect(screen.queryByText('Thinking…')).not.toBeInTheDocument()
    expect(screen.queryByText('Which items?')).not.toBeInTheDocument()
  })
})

/** A stream response whose events the test sends one at a time, as the backend does while it works. */
function heldStream() {
  const encoder = new TextEncoder()
  let controller: ReadableStreamDefaultController<Uint8Array> | undefined
  const body = new ReadableStream<Uint8Array>({
    start(c) {
      controller = c
    },
  })
  return {
    response: new HttpResponse(body, { headers: { 'Content-Type': 'text/event-stream' } }),
    send: (name: string, data: object) => controller?.enqueue(encoder.encode(`event: ${name}\ndata: ${JSON.stringify(data)}\n\n`)),
    close: () => controller?.close(),
  }
}

// The list page and the workspace share the conversation; both show it only when enabled (#393).
describe('AssistantPanel on the project list', () => {
  setupDockedWorkspace()

  const pages = (
    <Routes>
      <Route path="/projects" element={<ProjectListPage />} />
      <Route path="/projects/:projectId" element={<WorkspaceLayout />} />
    </Routes>
  )

  beforeEach(() => server.use(http.get(assistantUrl, () => HttpResponse.json({ enabled: true }))))
  afterEach(() => localStorage.clear())

  it('opens from the header and answers a question', async () => {
    const bodies: unknown[] = []
    server.use(
      http.post(assistantUrl, async ({ request }) => {
        bodies.push(await request.json())
        return answerStream({ answer: 'You have two projects.', tools_used: ['list_projects'], usage: { input_tokens: 0, output_tokens: 0 } })
      }),
    )
    const user = renderAt('/projects', pages, signedIn)

    await user.click(await screen.findByRole('button', { name: 'Ask the assistant' }))
    const panel = screen.getByRole('complementary', { name: 'Assistant' })
    await user.type(within(panel).getByRole('textbox', { name: 'Message to the assistant' }), 'Which projects do I have?{Enter}')

    expect(await within(panel).findByText('You have two projects.')).toBeInTheDocument()
    expect(within(panel).getByText('Read: project list')).toBeInTheDocument()
    expect(bodies).toEqual([{ messages: [{ role: 'user', content: 'Which projects do I have?' }] }])
  })

  it('opens element details on Attachments when entering the workspace', async () => {
    const user = renderAt('/projects', pages, signedIn)

    await user.click(await screen.findByRole('button', { name: 'Ask the assistant' }))
    expect(screen.getByRole('complementary', { name: 'Assistant' })).toBeInTheDocument()

    const allProjects = (await screen.findByRole('heading', { name: 'All projects' })).closest('section')
    await user.click(await within(allProjects!).findByRole('link', { name: 'Battery Security' }))

    expect(await screen.findByRole('navigation', { name: 'Project elements' })).toBeInTheDocument()
    expect(screen.getByRole('button', { name: 'Element details' })).toHaveAttribute('aria-expanded', 'true')
    expect(screen.getByRole('tab', { name: 'Attachments' })).toHaveAttribute('aria-selected', 'true')
  })

  it('keeps the workspace sidebar collapsed after leaving and reopening a project', async () => {
    const user = renderAt('/projects/headlamp', pages, signedIn)
    await user.click(await screen.findByRole('button', { name: 'Close sidebar' }))
    await user.click(screen.getByRole('link', { name: 'Projects' }))
    const section = (await screen.findByRole('heading', { name: 'All projects' })).closest('section')
    await user.click(await within(section!).findByRole('link', { name: 'Battery Security' }))
    expect(await screen.findByRole('button', { name: 'Element details' })).toHaveAttribute('aria-expanded', 'false')
  })

  it('keeps the conversation and an answer that is on its way when a project is opened', async () => {
    const { bodies, release } = holdSecondAnswer()
    const user = renderAt('/projects', pages, signedIn)
    await user.click(await screen.findByRole('button', { name: 'Ask the assistant' }))
    const input = screen.getByRole('textbox', { name: 'Message to the assistant' })
    await user.type(input, 'First{Enter}')
    await screen.findByText('Answer 1')
    await user.type(input, 'Second{Enter}')

    const allProjects = (await screen.findByRole('heading', { name: 'All projects' })).closest('section')
    await user.click(await within(allProjects!).findByRole('link', { name: 'Battery Security' }))
    await screen.findByRole('navigation', { name: 'Project elements' })

    await user.click(await screen.findByRole('tab', { name: 'AI' }))
    const panel = screen.getByRole('tabpanel', { name: 'AI' })
    expect(input).not.toBeInTheDocument()
    expect(within(panel).getByText('First')).toBeInTheDocument()
    expect(within(panel).getByText('Answer 1')).toBeInTheDocument()
    expect(within(panel).getByText('Second')).toBeInTheDocument()
    expect(within(panel).getByText('Thinking…')).toBeInTheDocument()

    release()

    expect(await within(panel).findByText('Answer 2')).toBeInTheDocument()
    expect(bodies).toHaveLength(2)

    await user.click(within(panel).getByRole('button', { name: 'New conversation' }))
    expect(within(panel).queryByText('Answer 2')).toBeNull()
    expect(within(panel).queryByRole('button', { name: 'New conversation' })).toBeNull()
    expect(within(panel).getByRole('textbox', { name: 'Message to the assistant' })).toHaveFocus()
  })

  it('names the open project with every question in the workspace, the one open now after a switch', async () => {
    const first = '11111111-1111-4111-8111-111111111111'
    const second = '22222222-2222-4222-8222-222222222222'
    const bodies: unknown[] = []
    server.use(
      http.post(assistantUrl, async ({ request }) => {
        bodies.push(await request.json())
        return answerStream({ answer: `Answer ${bodies.length}`, tools_used: [], usage: noUsage })
      }),
    )
    const tree = providers('/projects', projectPanel(first))
    const { rerender } = render(tree(signedIn))
    const user = userEvent.setup()

    await user.click(screen.getByRole('button', { name: 'What is this project about?' }))
    await screen.findByText('Answer 1')
    // The conversation stays when the user opens another project; the next question names that one.
    rerender(providers('/projects', projectPanel(second))(signedIn))
    await user.type(screen.getByRole('textbox', { name: 'Message to the assistant' }), 'And this one?{Enter}')
    await screen.findByText('Answer 2')

    expect(bodies).toEqual([
      { messages: [{ role: 'user', content: 'What is this project about?' }], project_id: first },
      {
        messages: [
          { role: 'user', content: 'What is this project about?' },
          { role: 'assistant', content: 'Answer 1' },
          { role: 'user', content: 'And this one?' },
        ],
        project_id: second,
      },
    ])
  })

  it('names the element open in the workspace with the open project and suggests questions about it', async () => {
    const project = '11111111-1111-4111-8111-111111111111'
    const asset = '33333333-3333-4333-8333-333333333333'
    const bodies: unknown[] = []
    server.use(
      http.post(assistantUrl, async ({ request }) => {
        bodies.push(await request.json())
        return answerStream({ answer: 'ok', tools_used: [], usage: noUsage })
      }),
    )
    const user = renderAt(`/projects/${project}/assets/${asset}/relations`, projectPanel(project), signedIn)

    expect(screen.queryByRole('button', { name: 'What is this project about?' })).not.toBeInTheDocument()
    await user.click(screen.getByRole('button', { name: 'Which cybersecurity properties does this asset have?' }))
    await screen.findByText('ok')

    expect(bodies).toEqual([
      {
        messages: [{ role: 'user', content: 'Which cybersecurity properties does this asset have?' }],
        project_id: project,
        open_element: { type: 'asset', id: asset },
      },
    ])
  })

  it.each([
    ['an element the assistant cannot read yet', '/threat-scenarios/33333333-3333-4333-8333-333333333333'],
    ['an element of the example project', '/items/headlamp-ecu'],
    ['no element', ''],
  ])('names only the open project with %s', async (_, elementPath) => {
    const project = '11111111-1111-4111-8111-111111111111'
    const bodies: unknown[] = []
    server.use(
      http.post(assistantUrl, async ({ request }) => {
        bodies.push(await request.json())
        return answerStream({ answer: 'ok', tools_used: [], usage: noUsage })
      }),
    )
    const user = renderAt(`/projects/${project}${elementPath}`, projectPanel(project), signedIn)

    await user.click(screen.getByRole('button', { name: 'What is this project about?' }))
    await screen.findByText('ok')

    expect(bodies).toEqual([{ messages: [{ role: 'user', content: 'What is this project about?' }], project_id: project }])
  })

  it('does not name the example project, which only the frontend knows', async () => {
    const bodies: unknown[] = []
    server.use(
      http.post(assistantUrl, async ({ request }) => {
        bodies.push(await request.json())
        return answerStream({ answer: 'ok', tools_used: [], usage: noUsage })
      }),
    )
    const user = renderAt('/projects/headlamp', pages, signedIn)

    await user.click(await screen.findByRole('tab', { name: 'AI' }))
    await user.type(screen.getByRole('textbox', { name: 'Message to the assistant' }), 'Hi{Enter}')
    await screen.findByText('ok')

    expect(bodies).toEqual([{ messages: [{ role: 'user', content: 'Hi' }] }])
  })

  it('hides the assistant when the API reports it as disabled, even if the panel was left open', async () => {
    localStorage.setItem('taramisu.assistant.open', '1')
    let statusRead = false
    server.use(
      http.get(assistantUrl, () => {
        statusRead = true
        return HttpResponse.json({ enabled: false })
      }),
    )
    renderAt('/projects', pages, signedIn)

    expect(await screen.findByRole('heading', { name: 'All projects' })).toBeInTheDocument()
    await waitFor(() => expect(statusRead).toBe(true))
    expect(screen.queryByRole('button', { name: 'Ask the assistant' })).not.toBeInTheDocument()
    expect(screen.queryByRole('complementary', { name: 'Assistant' })).not.toBeInTheDocument()
  })
})
