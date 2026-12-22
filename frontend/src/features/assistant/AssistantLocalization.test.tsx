import { setupDockedWorkspace } from '@/test/dockedWorkspace'
import { act, screen, within } from '@testing-library/react'
import { http, HttpResponse } from 'msw'
import { setupServer } from 'msw/node'
import { afterAll, afterEach, beforeAll, expect, it } from 'vitest'
import { i18n } from '@/i18n'
import { renderApp } from '@/test/renderApp'

const assistantUrl = 'http://api.test/api/v1/assistant'
const server = setupServer(http.get(assistantUrl, () => HttpResponse.json({ enabled: true })))

setupDockedWorkspace()
beforeAll(() => server.listen({ onUnhandledFrame: 'error' }))
afterEach(() => {
  server.resetHandlers()
  localStorage.removeItem('taramisu.assistant.open')
})
afterAll(() => server.close())

it('sends the displayed German suggestion and switches labels and numbers without rewriting the chat or draft', async () => {
  let body: unknown
  server.use(http.post(assistantUrl, async ({ request }) => {
    body = await request.json()
    const events: [string, object][] = [
      ['step_started', { step: 1, label: 'project list' }],
      ['step_finished', { step: 1, failed: false }],
      ['step_started', { step: 2, label: 'item definitions', record: 'Demo ECU' }],
      ['step_finished', { step: 2, failed: true }],
      ['answer', {
        answer: 'Du hast zwei Projekte.',
        tools_used: ['list_projects'],
        usage: { input_tokens: 1240, output_tokens: 180 },
      }],
    ]
    return new HttpResponse(events.map(([name, data]) => `event: ${name}\ndata: ${JSON.stringify(data)}\n\n`).join(''), {
      headers: { 'Content-Type': 'text/event-stream' },
    })
  }))
  await i18n.changeLanguage('de')
  const { user } = renderApp('/projects')
  await user.click(await screen.findByRole('button', { name: 'Assistenten fragen' }))
  const panel = within(screen.getByRole('complementary', { name: 'Assistent' }))
  await user.click(panel.getByRole('button', { name: 'Welche Projekte habe ich?' }))
  expect(await panel.findByText('Du hast zwei Projekte.')).toBeInTheDocument()
  expect(body).toEqual({ messages: [{ role: 'user', content: 'Welche Projekte habe ich?' }] })
  expect(panel.getByText('Gelesen: Projektliste · 1.240 Eingabe-Token / 180 Ausgabe-Token')).toBeInTheDocument()
  await user.click(panel.getByText('2 Schritte, 1 fehlgeschlagen'))
  expect(panel.getByText('Gelesen: Projektliste')).toBeVisible()
  expect(panel.getByText('Lesen fehlgeschlagen: Item-Definitionen von Demo ECU')).toBeVisible()
  await user.type(panel.getByRole('textbox', { name: 'Nachricht an den Assistenten' }), 'Und welche Rolle?')

  await act(() => i18n.changeLanguage('en'))
  expect(panel.getByText('Read: project list · 1,240 tokens in / 180 out')).toBeInTheDocument()
  expect(panel.getByText('2 steps, 1 failed')).toBeInTheDocument()
  expect(panel.getByText('Could not read the item definitions of Demo ECU')).toBeVisible()
  expect(panel.getByText('Welche Projekte habe ich?')).toBeInTheDocument()
  expect(panel.getByText('Du hast zwei Projekte.')).toBeInTheDocument()
  expect(panel.getByRole('textbox', { name: 'Message to the assistant' })).toHaveValue('Und welche Rolle?')
})

it.each([
  [401, 'Melde dich an, um dem Assistenten Fragen zu deinen Projekten zu stellen.', 'Sign in to ask the assistant about your projects.'],
  [422, 'Überprüfe deine Frage und versuche es erneut.', 'Check your question and try again.'],
  [429, 'Der Assistent ist ausgelastet.', 'The assistant is busy.'],
  [503, 'Der Assistent ist gerade nicht verfügbar.', 'The assistant is not available right now.'],
  [500, 'Der Assistent hat nicht geantwortet.', 'The assistant did not answer.'],
])('translates project suggestions and the %i error while keeping the failed question', async (status, de, en) => {
  server.use(http.post(assistantUrl, () => HttpResponse.json({ status, detail: 'from server' }, { status })))
  const { user } = renderApp('/projects/headlamp')
  await user.click(await screen.findByRole('tab', { name: 'AI' }))
  await act(() => i18n.changeLanguage('de'))
  await user.click(screen.getByRole('button', { name: 'Worum geht es in diesem Projekt?' }))
  expect(await screen.findByRole('alert')).toHaveTextContent(de)
  await act(() => i18n.changeLanguage('en'))
  expect(screen.getByRole('alert')).toHaveTextContent(en)
  expect(screen.getByRole('textbox', { name: 'Message to the assistant' })).toHaveValue('Worum geht es in diesem Projekt?')
})
