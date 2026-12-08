import { screen, waitFor } from '@testing-library/react'
import { HttpResponse, http } from 'msw'
import { setupServer } from 'msw/node'
import { afterAll, afterEach, beforeAll, describe, expect, it, vi } from 'vitest'
import { renderApp } from '@/test/renderApp'
import { notifications } from '@/test/notifications'

const server = setupServer()
beforeAll(() => server.listen({ onUnhandledRequest: 'error' }))
afterEach(() => server.resetHandlers())
afterAll(() => server.close())

function importFile(text: string) {
  const file = new File([text], 'tara.json', { type: 'application/json' })
  // jsdom File lacks text(), which the browser provides.
  Object.defineProperty(file, 'text', { value: () => Promise.resolve(text) })
  return file
}

describe('project import feedback', () => {
  it('reports the completed import once after the server confirms it', async () => {
    const received = vi.fn<(body: unknown) => void>()
    server.use(http.post('http://api.test/api/v1/projects/import', async ({ request }) => {
      received(await request.json())
      return HttpResponse.json({ id: 'imported-project' })
    }))
    const { user } = renderApp('/projects')
    await user.upload(screen.getByLabelText('Import'), importFile('{"name":"Imported project"}'))
    expect(await notifications().findByText('Project imported from “tara.json”')).toBeInTheDocument()
    expect(received).toHaveBeenCalledExactlyOnceWith({ name: 'Imported project' })
    expect(notifications().getAllByText('Project imported from “tara.json”')).toHaveLength(1)
  })

  it('reports a rejected import without success or duplicate inline errors', async () => {
    server.use(http.post('http://api.test/api/v1/projects/import', () => HttpResponse.json({ detail: 'Internal private details' }, { status: 500 })))
    const { user } = renderApp('/projects')
    await user.upload(screen.getByLabelText('Import'), importFile('{}'))
    expect(await notifications().findByText('Check the JSON file and select it again to retry.')).toBeInTheDocument()
    expect(notifications().queryByText(/Project imported/)).not.toBeInTheDocument()
    expect(screen.queryByRole('alert')).not.toBeInTheDocument()
    expect(screen.queryByText('Internal private details')).not.toBeInTheDocument()
    await waitFor(() => expect(screen.getByRole('button', { name: 'Import' })).toBeEnabled())
  })
})
