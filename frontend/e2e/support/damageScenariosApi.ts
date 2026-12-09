import type { Page } from '@playwright/test'

interface DamageScenario {
  id: string
  item_definition_id: string
  display_id: string
  version: number
  title: string
}

/**
 * Serves `/api/v1/item-definitions/{item_definition_id}/damage-scenarios` from memory for tests that link to damage
 * scenarios: list, create and get, without impact ratings or asset property links. Call it after `stubItemsApi`,
 * whose empty lists it replaces. `damage-scenario-crud.spec.ts` covers editing, rating and deleting.
 */
export async function stubDamageScenariosApi(page: Page) {
  const scenarios = new Map<string, DamageScenario>()
  // Numbered by the stub and never reused, as in the backend; the tests use one project per stub.
  let lastNumber = 0

  await page.route(/\/api\/v1\/item-definitions\/[^/]+\/damage-scenarios(\/[^?]*)?(\?.*)?$/, async (route) => {
    const request = route.request()
    // /api/v1/item-definitions/{item}/damage-scenarios/{damage}/impact-ratings
    const [, , , , itemId, , scenarioId, nested] = new URL(request.url()).pathname.split('/')
    if (nested === 'impact-ratings') return route.fulfill({ json: [] })
    if (!scenarioId) {
      if (request.method() === 'GET') return route.fulfill({ json: [...scenarios.values()].filter((s) => s.item_definition_id === itemId) })
      const scenario: DamageScenario = {
        ...(request.postDataJSON() as Pick<DamageScenario, 'title'>),
        id: crypto.randomUUID(),
        item_definition_id: itemId,
        display_id: `DS-${++lastNumber}`,
        version: 1,
      }
      scenarios.set(scenario.id, scenario)
      return route.fulfill({ status: 201, json: scenario })
    }
    const scenario = scenarios.get(scenarioId)
    if (!scenario || scenario.item_definition_id !== itemId) {
      return route.fulfill({ status: 404, json: { status: 404, title: 'Not Found', detail: 'damage scenario not found' } })
    }
    return route.fulfill({ json: scenario })
  })
}
