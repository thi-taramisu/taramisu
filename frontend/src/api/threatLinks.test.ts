import { http, HttpResponse } from 'msw'
import { setupServer } from 'msw/node'
import { afterAll, afterEach, beforeAll, describe, expect, it } from 'vitest'
import { createApiClient } from './client'
import { createThreatLinks } from './threatLinks'

const baseUrl = 'http://api.test'
const itemId = '0b7e1d2c-3a4f-4b5c-8d6e-7f8a9b0c1d2e'
const damageLinks = `${baseUrl}/api/v1/item-definitions/${itemId}/threat-damage-links`
const pathLinks = `${baseUrl}/api/v1/item-definitions/${itemId}/threat-attack-path-links`
const server = setupServer()

beforeAll(() => server.listen({ onUnhandledFrame: 'error' }))
afterEach(() => server.resetHandlers())
afterAll(() => server.close())

const links = () => createThreatLinks(createApiClient({ baseUrl }))

describe('createThreatLinks', () => {
  it('reads every page of the damage scenario links of an item', async () => {
    const rows = Array.from({ length: 101 }, (_, i) => ({ id: `link-${i}`, threat_scenario_id: `threat-${i}`, damage_scenario_id: 'damage-1' }))
    server.use(http.get(damageLinks, ({ request }) => {
      const offset = Number(new URL(request.url).searchParams.get('offset'))
      return HttpResponse.json(rows.slice(offset, offset + 100))
    }))

    const read = await links().damageScenarios.list(itemId)
    expect(read).toHaveLength(101)
    expect(read[100]).toEqual({ id: 'link-100', threatScenarioId: 'threat-100', otherId: 'damage-1' })
  })

  it('adds an attack path link with both IDs in the body', async () => {
    let sent: unknown
    server.use(http.post(pathLinks, async ({ request }) => {
      sent = await request.json()
      return HttpResponse.json({ id: 'link-1', threat_scenario_id: 'threat-1', attack_path_id: 'path-1' }, { status: 201 })
    }))

    await links().attackPaths.add(itemId, 'threat-1', 'path-1')
    expect(sent).toEqual({ threat_scenario_id: 'threat-1', attack_path_id: 'path-1' })
  })

  it('removes only the links between the two, without If-Match since links have no version', async () => {
    const deleted: string[] = []
    server.use(
      http.get(damageLinks, () => HttpResponse.json([
        { id: 'link-1', threat_scenario_id: 'threat-1', damage_scenario_id: 'damage-1' },
        { id: 'link-2', threat_scenario_id: 'threat-1', damage_scenario_id: 'damage-2' },
        { id: 'link-3', threat_scenario_id: 'threat-2', damage_scenario_id: 'damage-1' },
      ])),
      http.delete(`${damageLinks}/:id`, ({ params, request }) => {
        deleted.push(`${String(params.id)} ${request.headers.get('If-Match') ?? 'no If-Match'}`)
        return new HttpResponse(null, { status: 204 })
      }),
    )

    await links().damageScenarios.remove(itemId, 'threat-1', 'damage-1')
    expect(deleted).toEqual(['link-1 no If-Match'])
  })

  it('removes nothing, without an error, when the link is already gone', async () => {
    server.use(http.get(pathLinks, () => HttpResponse.json([])))

    await expect(links().attackPaths.remove(itemId, 'threat-1', 'path-1')).resolves.toBeUndefined()
  })
})
