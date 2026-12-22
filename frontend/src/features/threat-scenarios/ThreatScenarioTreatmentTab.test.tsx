import { screen, waitFor, within } from '@testing-library/react'
import { http, HttpResponse } from 'msw'
import { setupServer } from 'msw/node'
import { afterAll, afterEach, beforeAll, describe, expect, it } from 'vitest'
import { createApiClient } from '@/api/client'
import { createItemApi } from '@/api/items'
import { createMockItemApi } from '@/test/mocks/mockItemApi'
import { createMockProjectApi } from '@/test/mocks/mockProjectApi'
import type { ItemDefinition } from '@/api/models/item'
import type { Project, ProjectRole } from '@/api/models/project'
import type { TreatmentDecision, TreatmentDecisionBody } from '@/api/models/threatScenario'
import { renderApp } from '@/test/renderApp'

const baseUrl = 'http://api.test'
const projectId = '50000000-0000-4000-8000-000000000001'
const itemId = '50000000-0000-4000-8000-000000000002'
const scenarioId = '50000000-0000-4000-8000-000000000003'
const riskId = '50000000-0000-4000-8000-000000000004'
const damage = { id: 'damage-1', item_definition_id: itemId, display_id: 'DS-1', title: 'Loss of control', version: 1 }
const attackPath = { id: 'path-1', item_definition_id: itemId, display_id: 'AP-1', title: 'Forged message', version: 1 }
const item: ItemDefinition = {
  id: itemId, display_id: 'IT-1', tara_project_id: projectId, name: 'Controller', scope_type: 'ITEM',
  created_at: '2026-11-28T12:00:00Z', version: 1,
}
const scenario = { id: scenarioId, item_definition_id: itemId, display_id: 'TS-1', title: 'Incorrect configuration', version: 1 }
const decisionsUrl = `${baseUrl}/api/v1/threat-scenarios/${scenarioId}/risk-treatment-decisions`
const server = setupServer(
  http.get(`${baseUrl}/api/v1/projects/${projectId}/item-definitions`, () => HttpResponse.json([item])),
  http.get(`${baseUrl}/api/v1/projects/${projectId}/item-definitions/${itemId}`, () => HttpResponse.json(item)),
  ...['assets', 'damage-scenario-asset-properties', 'threat-scenario-asset-properties']
    .map((list) => http.get(`${baseUrl}/api/v1/item-definitions/${itemId}/${list}`, () => HttpResponse.json([]))),
  http.get(`${baseUrl}/api/v1/item-definitions/${itemId}/threat-scenarios`, () => HttpResponse.json([scenario])),
  http.get(`${baseUrl}/api/v1/item-definitions/${itemId}/threat-scenarios/${scenarioId}`, () => HttpResponse.json(scenario)),
  http.get(`${baseUrl}/api/v1/item-definitions/${itemId}/damage-scenarios`, () => HttpResponse.json([damage])),
  http.get(`${baseUrl}/api/v1/item-definitions/${itemId}/damage-scenarios/${damage.id}/impact-ratings`, () => HttpResponse.json([
    { id: 'rating-1', damage_scenario_id: damage.id, impact_category: 'FINANCIAL', rating_value: 'MODERATE', version: 1 },
  ])),
  http.get(`${baseUrl}/api/v1/item-definitions/${itemId}/attack-paths`, () => HttpResponse.json([attackPath])),
  http.get(`${baseUrl}/api/v1/item-definitions/${itemId}/threat-damage-links`, () => HttpResponse.json([{ id: 'link-1', threat_scenario_id: scenarioId, damage_scenario_id: damage.id }])),
  http.get(`${baseUrl}/api/v1/item-definitions/${itemId}/threat-attack-path-links`, () => HttpResponse.json([{ id: 'link-2', threat_scenario_id: scenarioId, attack_path_id: attackPath.id }])),
  http.get(`${baseUrl}/api/v1/threat-scenarios/${scenarioId}/risks`, () => HttpResponse.json({
    feasibility: { rating: 'MEDIUM', attack_path_id: attackPath.id }, max_risk_score: 3,
    attack_paths: [{ id: attackPath.id, feasibility_rating: 'MEDIUM', is_partial_early_stage: false }],
    risk_values: [{ id: riskId, threat_scenario_id: scenarioId, impact_rating_id: 'rating-1', risk_score: 3, determination_method: 'RISK_MATRIX', version: 1 }],
  })),
)

beforeAll(() => server.listen({ onUnhandledFrame: 'error' }))
afterEach(() => server.resetHandlers())
afterAll(() => server.close())

function renderProject(role: ProjectRole, archived = false, path = `/threat-scenarios/${scenarioId}/treatment`) {
  const project: Project = {
    id: projectId, name: 'Controls', description: '', role, archived,
    favorite: false, hasImage: false, updatedAt: item.created_at,
  }
  const projects = createMockProjectApi([project])
  const mocks = createMockItemApi(projects)
  return renderApp(`/projects/${projectId}${path}`, {
    ...mocks, ...createItemApi(createApiClient({ baseUrl })),
  })
}

const dialogNamed = async (name: string) => within(await screen.findByRole('dialog', { name }))
const findRisk = async (name: RegExp) => {
  const rows = within(await screen.findByRole('region', { name: 'Risk treatment' })).getAllByRole('listitem')
  return within(rows.find((row) => name.test(row.textContent ?? ''))!)
}

describe('treatment in a project from the backend', () => {
  it('opens the matching assessed risk from its risk row and shows the recorded rationale', async () => {
    server.use(http.get(decisionsUrl, () => HttpResponse.json([{
      id: 'decision-id', threat_scenario_id: scenarioId, risk_value_id: riskId,
      treatment_option: 'REDUCING', decision_rationale: 'Limit the exposure', version: 1,
    }])))
    const { user } = renderProject('VIEWER', false, `/threat-scenarios/${scenarioId}/risks`)

    await user.click(await screen.findByRole('link', { name: 'View treatment for DS-1 · Financial' }))
    const rationale = await screen.findByText('Limit the exposure')
    expect(rationale.closest('li')).toHaveFocus()
    expect(screen.getByText(/Implementation and verification are separate steps/)).toBeVisible()
    expect(screen.getByText(/No separate residual risk assessment is available/)).toBeVisible()
  })

  it('creates, edits and deletes the decision on a risk', async () => {
    let saved: TreatmentDecision | undefined
    const decisionId = '50000000-0000-4000-8000-000000000005'
    server.use(
      http.get(decisionsUrl, () => HttpResponse.json(saved ? [saved] : [])),
      http.post(decisionsUrl, async ({ request }) => {
        saved = { id: decisionId, threat_scenario_id: scenarioId, version: 1, ...await request.json() as TreatmentDecisionBody }
        return HttpResponse.json(saved, { status: 201 })
      }),
      http.patch(`${decisionsUrl}/${decisionId}`, async ({ request }) => {
        expect(request.headers.get('If-Match')).toBe('"1"')
        saved = { id: decisionId, threat_scenario_id: scenarioId, version: 2, ...await request.json() as TreatmentDecisionBody }
        return HttpResponse.json(saved)
      }),
      http.delete(`${decisionsUrl}/${decisionId}`, ({ request }) => {
        expect(request.headers.get('If-Match')).toBe('"2"')
        saved = undefined
        return new HttpResponse(null, { status: 204 })
      }),
    )
    const { user } = renderProject('EDITOR')
    await user.click(await screen.findByRole('button', { name: 'Decide: DS-1 Financial' }))
    let dialog = await dialogNamed('Decide risk treatment')
    await user.click(dialog.getByRole('radio', { name: 'Retain' }))
    await user.click(dialog.getByRole('button', { name: 'Save' }))
    // Retaining is only allowed with a claim, which the rationale states.
    expect(dialog.getByRole('alert')).toHaveTextContent('A cybersecurity claim is required')
    expect(saved).toBeUndefined()
    await user.type(dialog.getByLabelText(/Cybersecurity claim/), 'Acceptance documented')
    await user.click(dialog.getByRole('button', { name: 'Save' }))

    expect(await screen.findByText('Acceptance documented')).toBeInTheDocument()
    expect(saved).toMatchObject({ risk_value_id: riskId, treatment_option: 'RETAINING', is_cybersecurity_claim: true, decision_rationale: 'Acceptance documented' })
    expect(screen.getByText('All risks decided')).toBeInTheDocument()

    await user.click(screen.getByRole('button', { name: 'Edit decision: Retain for DS-1 Financial' }))
    dialog = await dialogNamed('Edit risk treatment')
    await user.click(dialog.getByRole('radio', { name: 'Reduce' }))
    await user.clear(dialog.getByLabelText(/Rationale/))
    await user.click(dialog.getByRole('button', { name: 'Save' }))
    await user.click(await screen.findByRole('button', { name: 'Delete decision: Reduce for DS-1 Financial' }))
    expect(saved).toMatchObject({ risk_value_id: riskId, treatment_option: 'REDUCING', is_cybersecurity_claim: false, decision_rationale: null })

    await user.click(within(await screen.findByRole('alertdialog')).getByRole('button', { name: 'Delete' }))
    expect(await screen.findByText('Not decided yet')).toBeInTheDocument()
  })

  it.each<[ProjectRole, boolean]>([['VIEWER', false], ['OWNER', true]])('shows decisions without editing controls for role %s and archived=%s', async (role, archived) => {
    server.use(http.get(decisionsUrl, () => HttpResponse.json([{
      id: 'decision-id', threat_scenario_id: scenarioId, risk_value_id: riskId, treatment_option: 'REDUCING', decision_rationale: 'Limit the exposure', version: 1,
    }])))
    renderProject(role, archived)
    expect(await screen.findByText('Limit the exposure')).toBeInTheDocument()
    expect(screen.queryByRole('button', { name: /decision:|Decide|Add another option/ })).not.toBeInTheDocument()
  })

  it('reports a decision that was changed meanwhile and keeps it', async () => {
    let current: TreatmentDecision = { id: 'decision-id', threat_scenario_id: scenarioId, risk_value_id: riskId, treatment_option: 'REDUCING', decision_rationale: 'Limit the exposure', version: 1 }
    const refused: (string | null)[] = []
    const refuse = ({ request }: { request: Request }) => {
      refused.push(request.headers.get('If-Match'))
      return HttpResponse.json({ detail: 'changed' }, { status: 412 })
    }
    server.use(
      http.get(decisionsUrl, () => HttpResponse.json([current])),
      http.patch(`${decisionsUrl}/decision-id`, refuse),
      http.delete(`${decisionsUrl}/decision-id`, refuse),
    )
    const { user } = renderProject('EDITOR')
    await user.click(await screen.findByRole('button', { name: /^Edit decision/ }))
    const dialog = await dialogNamed('Edit risk treatment')
    current = { ...current, decision_rationale: 'Changed by someone else', version: 2 }
    await user.click(dialog.getByRole('button', { name: 'Save' }))
    expect(await dialog.findByRole('alert')).toHaveTextContent('This decision was changed meanwhile.')
    await user.click(dialog.getByRole('button', { name: 'Cancel' }))
    expect(await screen.findByText('Changed by someone else')).toBeInTheDocument()

    await user.click(screen.getByRole('button', { name: /^Delete decision/ }))
    const confirmation = within(await screen.findByRole('alertdialog'))
    await user.click(confirmation.getByRole('button', { name: 'Delete' }))
    expect(await confirmation.findByRole('alert')).toHaveTextContent('This decision was changed meanwhile.')
    expect(refused).toEqual(['"1"', '"2"'])
  })
})

/** The example project without the decisions that its first threat scenario starts with. */
async function undecidedApi() {
  const api = createMockItemApi()
  const { treatmentDecisions, deleteTreatmentDecision } = api.threatScenarios
  for (const decision of await treatmentDecisions('headlamp', 'ts-01')) await deleteTreatmentDecision('headlamp', decision)
  return api
}

describe('treatment in the example project', () => {
  const page = '/projects/headlamp/threat-scenarios/ts-01'

  it('decides all open risks at once and lets one risk have another option', async () => {
    const api = await undecidedApi()
    const { user } = renderApp(`${page}/treatment`, api)
    const { riskValues } = await api.threatScenarios.risks('headlamp', 'ts-01')
    await user.click(await screen.findByRole('button', { name: `Decide all open (${riskValues.length})` }))
    const dialog = await dialogNamed('Decide risk treatment')
    for (const risk of dialog.getAllByRole('checkbox')) expect(risk).toBeChecked()
    await user.click(dialog.getByRole('button', { name: `Save for ${riskValues.length} risks` }))
    expect(dialog.getByRole('alert')).toHaveTextContent('Select an option.')
    await user.click(dialog.getByRole('radio', { name: 'Reduce' }))
    await user.click(dialog.getByRole('button', { name: `Save for ${riskValues.length} risks` }))

    expect(await screen.findByText('All risks decided')).toBeInTheDocument()
    const decisions = await api.threatScenarios.treatmentDecisions('headlamp', 'ts-01')
    expect(decisions.map((decision) => decision.risk_value_id).toSorted()).toEqual(riskValues.map(({ id }) => id).toSorted())

    await user.click((await findRisk(/Safety/)).getByRole('button', { name: /^Add another option/ }))
    const second = await dialogNamed('Decide risk treatment')
    expect(second.getByRole('radio', { name: 'Reduce' })).toBeDisabled()
    await user.click(second.getByRole('radio', { name: 'Avoid' }))
    await user.click(second.getByRole('button', { name: 'Save' }))
    expect(await (await findRisk(/Safety/)).findByText('Avoid')).toBeInTheDocument()
  })

  it('refreshes what the project page shows of the decisions after a save', async () => {
    const app = renderApp(`${page}/treatment`, await undecidedApi())
    const analysis = ['projects', 'headlamp', 'items', 'i-01', 'analysis']
    const other = ['projects', 'other', 'items', 'i-01', 'analysis']
    for (const key of [analysis, other]) app.queryClient.setQueryData(key, {})
    await app.user.click(await screen.findByRole('button', { name: /^Decide all open/ }))
    const dialog = await dialogNamed('Decide risk treatment')
    await app.user.click(dialog.getByRole('radio', { name: 'Reduce' }))
    await app.user.click(dialog.getByRole('button', { name: /^Save for/ }))

    await waitFor(() => expect(app.queryClient.getQueryState(analysis)?.isInvalidated).toBe(true))
    expect(app.queryClient.getQueryState(other)?.isInvalidated).toBe(false)
  })

  it('shows a decision on a risk that was added meanwhile at that risk after a save', async () => {
    const api = await undecidedApi()
    const { risks, createTreatmentDecision } = api.threatScenarios
    const [added] = (await risks('headlamp', 'ts-01')).riskValues
    let isAdded = false
    api.threatScenarios.risks = async (...args) => {
      const current = await risks(...args)
      return isAdded ? current : { ...current, riskValues: current.riskValues.filter(({ id }) => id !== added.id) }
    }
    const { user } = renderApp(`${page}/treatment`, api)
    await user.click(await screen.findByRole('button', { name: /^Decide/ }))
    const dialog = await dialogNamed('Decide risk treatment')
    isAdded = true
    await createTreatmentDecision('headlamp', 'ts-01', { risk_value_id: added.id, treatment_option: 'AVOIDING', decision_rationale: 'Decided by another reviewer' })
    await user.click(dialog.getByRole('radio', { name: 'Reduce' }))
    await user.click(dialog.getByRole('button', { name: /^Save/ }))

    expect(await (await findRisk(/Decided by another reviewer/)).findByText('Avoid')).toBeInTheDocument()
    expect(screen.queryByText('Decisions without a risk')).not.toBeInTheDocument()
  })

  it('does not decide a risk twice when saving several fails halfway', async () => {
    const api = await undecidedApi()
    const create = api.threatScenarios.createTreatmentDecision
    const { riskValues } = await api.threatScenarios.risks('headlamp', 'ts-01')
    let calls = 0
    api.threatScenarios.createTreatmentDecision = (...args) => ++calls === 2 ? Promise.reject(new Error('offline')) : create(...args)
    const { user } = renderApp(`${page}/treatment`, api)
    await user.click(await screen.findByRole('button', { name: /^Decide all/ }))
    const dialog = await dialogNamed('Decide risk treatment')
    await user.click(dialog.getByRole('radio', { name: 'Reduce' }))
    await user.click(dialog.getByRole('button', { name: /^Save/ }))
    expect(await dialog.findByRole('alert')).toHaveTextContent('could not be saved')
    await user.click(dialog.getByRole('button', { name: /^Save/ }))

    expect(await screen.findByText('All risks decided')).toBeInTheDocument()
    expect(await api.threatScenarios.treatmentDecisions('headlamp', 'ts-01')).toHaveLength(riskValues.length)
  })

  it('does not decide a risk twice when only the response of a saved decision gets lost', async () => {
    const api = await undecidedApi()
    const create = api.threatScenarios.createTreatmentDecision
    const { riskValues } = await api.threatScenarios.risks('headlamp', 'ts-01')
    let calls = 0
    api.threatScenarios.createTreatmentDecision = async (...args) => {
      const decision = await create(...args)
      if (++calls === 1) throw new Error('connection lost')
      return decision
    }
    const { user } = renderApp(`${page}/treatment`, api)
    await user.click(await screen.findByRole('button', { name: /^Decide all/ }))
    const dialog = await dialogNamed('Decide risk treatment')
    await user.click(dialog.getByRole('radio', { name: 'Reduce' }))
    await user.type(dialog.getByRole('textbox'), 'Limit the exposure')
    await user.click(dialog.getByRole('button', { name: /^Save/ }))
    expect(await dialog.findByRole('alert')).toHaveTextContent('could not be saved')
    await user.click(dialog.getByRole('button', { name: /^Save/ }))

    expect(await screen.findByText('All risks decided')).toBeInTheDocument()
    const decisions = await api.threatScenarios.treatmentDecisions('headlamp', 'ts-01')
    expect(decisions.map((decision) => decision.risk_value_id).toSorted()).toEqual(riskValues.map(({ id }) => id).toSorted())
  })

  /** Makes the first decision get stored although its response is lost, and leaves the dialog with the failure. */
  async function loseFirstResponse() {
    const api = await undecidedApi()
    const create = api.threatScenarios.createTreatmentDecision
    let calls = 0
    api.threatScenarios.createTreatmentDecision = async (...args) => {
      const decision = await create(...args)
      if (++calls === 1) throw new Error('connection lost')
      return decision
    }
    const { user } = renderApp(`${page}/treatment`, api)
    await user.click(await screen.findByRole('button', { name: /^Decide all/ }))
    const dialog = await dialogNamed('Decide risk treatment')
    await user.click(dialog.getByRole('radio', { name: 'Reduce' }))
    await user.type(dialog.getByRole('textbox'), 'Limit the exposure')
    await user.click(dialog.getByRole('button', { name: /^Save/ }))
    expect(await dialog.findByRole('alert')).toHaveTextContent('could not be saved')
    const [lost] = await api.threatScenarios.treatmentDecisions('headlamp', 'ts-01')
    return { api, user, dialog, lost }
  }

  it('shows the decision whose response got lost for editing when the rationale is edited before trying again', async () => {
    const { api, user, dialog, lost } = await loseFirstResponse()
    await user.type(dialog.getByRole('textbox'), ' further')
    await user.click(dialog.getByRole('button', { name: /^Save/ }))

    const edit = await dialogNamed('Edit risk treatment')
    expect(edit.getByRole('status')).toHaveTextContent('already saved with other details')
    expect(edit.getByRole('textbox')).toHaveValue('Limit the exposure')
    const decisions = await api.threatScenarios.treatmentDecisions('headlamp', 'ts-01')
    expect(decisions.find(({ id }) => id === lost.id)?.decision_rationale).toBe('Limit the exposure')
    expect(decisions.filter(({ id }) => id !== lost.id).every(({ decision_rationale }) => decision_rationale === 'Limit the exposure further')).toBe(true)

    await user.type(edit.getByRole('textbox'), ' further')
    await user.click(edit.getByRole('button', { name: 'Save' }))
    expect(await screen.findByText('All risks decided')).toBeInTheDocument()
    expect((await api.threatScenarios.treatmentDecisions('headlamp', 'ts-01')).every(({ decision_rationale }) => decision_rationale === 'Limit the exposure further')).toBe(true)
  })

  it('keeps the change of another reviewer to the decision whose response got lost when trying again', async () => {
    const { api, user, dialog, lost } = await loseFirstResponse()
    await api.threatScenarios.updateTreatmentDecision('headlamp', lost, {
      treatment_option: 'REDUCING', risk_value_id: lost.risk_value_id, decision_rationale: 'Changed by another reviewer', is_cybersecurity_claim: false,
    })
    await user.click(dialog.getByRole('button', { name: /^Save/ }))

    const edit = await dialogNamed('Edit risk treatment')
    expect(edit.getByRole('textbox')).toHaveValue('Changed by another reviewer')
    const decisions = await api.threatScenarios.treatmentDecisions('headlamp', 'ts-01')
    expect(decisions.find(({ id }) => id === lost.id)?.decision_rationale).toBe('Changed by another reviewer')
    await user.click(edit.getByRole('button', { name: 'Cancel' }))
    expect((await api.threatScenarios.treatmentDecisions('headlamp', 'ts-01')).find(({ id }) => id === lost.id)?.decision_rationale).toBe('Changed by another reviewer')
  })

  it('assigns a decision without a risk to one', async () => {
    const api = await undecidedApi()
    await api.threatScenarios.createTreatmentDecision('headlamp', 'ts-01', { treatment_option: 'REDUCING', decision_rationale: 'For all of it' })
    const { user } = renderApp(`${page}/treatment`, api)
    const section = within(await screen.findByRole('region', { name: 'Decisions without a risk' }))
    await user.click(section.getByRole('button', { name: /^Edit decision/ }))
    const dialog = await dialogNamed('Edit risk treatment')
    await user.click(dialog.getByRole('radio', { name: /Safety/ }))
    await user.click(dialog.getByRole('button', { name: 'Save' }))

    expect(await (await findRisk(/Safety/)).findByText('For all of it')).toBeInTheDocument()
    expect(screen.queryByRole('region', { name: 'Decisions without a risk' })).not.toBeInTheDocument()
  })

  it('does not assign a decision to a risk that already has its option', async () => {
    const api = await undecidedApi()
    const { riskValues } = await api.threatScenarios.risks('headlamp', 'ts-01')
    for (const { id } of riskValues) await api.threatScenarios.createTreatmentDecision('headlamp', 'ts-01', { treatment_option: 'REDUCING', risk_value_id: id })
    await api.threatScenarios.createTreatmentDecision('headlamp', 'ts-01', { treatment_option: 'REDUCING' })
    const { user } = renderApp(`${page}/treatment`, api)
    const section = within(await screen.findByRole('region', { name: 'Decisions without a risk' }))
    await user.click(section.getByRole('button', { name: /^Edit decision/ }))
    const dialog = await dialogNamed('Edit risk treatment')
    await user.click(dialog.getByRole('radio', { name: /Safety/ }))
    await user.click(dialog.getByRole('button', { name: 'Save' }))
    expect(dialog.getByRole('alert')).toHaveTextContent('Already chosen for this risk.')

    await user.click(dialog.getByRole('radio', { name: 'Avoid' }))
    await user.click(dialog.getByRole('button', { name: 'Save' }))
    expect(await (await findRisk(/Safety/)).findByText('Avoid')).toBeInTheDocument()
  })

  it('says what is missing while there is no risk', async () => {
    const api = createMockItemApi()
    const { risks } = api.threatScenarios
    api.threatScenarios.risks = async (...args) => ({ ...await risks(...args), riskValues: [] })
    renderApp(`${page}/treatment`, api)
    expect(await screen.findByText(/There is no risk value to treat yet/)).toBeInTheDocument()
    expect(screen.getByRole('link', { name: 'See on the Risks tab what it depends on.' })).toHaveAttribute('href', `${page}/risks`)
  })
})
