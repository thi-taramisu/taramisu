import type { Page } from '@playwright/test'

interface ThreatScenario {
  id: string
  item_definition_id: string
  display_id: string
  version: number
  title: string
  cause_of_compromise?: string | null
  elicitation_method?: string | null
  technical_notes?: string | null
}

/** Leaves out empty fields, as the backend does. */
function withoutNulls<T extends object>(entry: T) {
  return Object.fromEntries(Object.entries(entry).filter(([, value]) => value !== null && value !== undefined))
}

const problem = (status: number, title: string, detail: string) => ({ status, json: { status, title, detail } })

/**
 * Serves `/api/v1/item-definitions/{item_definition_id}/threat-scenarios` from memory, since `vite preview` runs
 * without the backend. Follows `backend/openapi.json`: list, create, get, update (PATCH, null clears a field) and
 * delete; a change with an outdated `If-Match` is rejected with 412.
 */
export async function stubThreatScenariosApi(page: Page) {
  const scenarios = new Map<string, ThreatScenario>()
  // Numbered by the stub and never reused, as in the backend; the tests use one project per stub.
  let lastNumber = 0

  await page.route(/\/api\/v1\/item-definitions\/[^/]+\/threat-scenarios(\/[^/?]+)?(\?.*)?$/, async (route) => {
    const request = route.request()
    const method = request.method()
    // /api/v1/item-definitions/{item}/threat-scenarios/{threat}
    const [, , , , itemId, , scenarioId] = new URL(request.url()).pathname.split('/')

    if (!scenarioId) {
      if (method === 'GET') return route.fulfill({ json: [...scenarios.values()].filter((s) => s.item_definition_id === itemId).map(withoutNulls) })
      const scenario: ThreatScenario = {
        ...(request.postDataJSON() as Pick<ThreatScenario, 'title'>),
        id: crypto.randomUUID(),
        item_definition_id: itemId,
        display_id: `TS-${++lastNumber}`,
        version: 1,
      }
      scenarios.set(scenario.id, scenario)
      return route.fulfill({ status: 201, json: withoutNulls(scenario) })
    }

    const scenario = scenarios.get(scenarioId)
    if (!scenario || scenario.item_definition_id !== itemId) return route.fulfill(problem(404, 'Not Found', 'threat scenario not found'))
    const ifMatch = request.headers()['if-match']
    if (method !== 'GET' && ifMatch !== undefined && ifMatch !== `"${scenario.version}"`) {
      return route.fulfill(problem(412, 'Precondition Failed', 'the threat scenario was changed'))
    }

    if (method === 'PATCH') Object.assign(scenario, request.postDataJSON(), { version: scenario.version + 1 })
    if (method === 'DELETE') {
      scenarios.delete(scenarioId)
      return route.fulfill({ status: 204 })
    }
    return route.fulfill({ json: withoutNulls(scenario) })
  })
}
