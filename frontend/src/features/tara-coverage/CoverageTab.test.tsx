import { screen, within } from '@testing-library/react'
import { describe, expect, it } from 'vitest'
import { telematicsItem } from '../../test/mocks/data/telematics'
import { createMockItemApi } from '../../test/mocks/mockItemApi'
import { renderApp } from '../../test/renderApp'

const page = '/projects/headlamp'
const gateway = { name: 'Gateway', scope_type: 'ITEM' as const, boundary: 'Gateway ECU', functions: 'Routes messages', operational_environment: 'Passenger car' }
const withTelematics = () => createMockItemApi(undefined, [telematicsItem()])
const main = () => within(screen.getByRole('main'))
const steps = () => within(main().getByRole('region', { name: 'Coverage' }))
const step = (name: RegExp) => steps().getByRole('button', { name })
const findings = (name: string) => within(main().getByRole('region', { name }))
const rows = (name: string) => findings(name).getAllByRole('listitem').map((row) => row.textContent)
const ready = () => main().findByRole('region', { name: 'Coverage' })

describe('coverage', () => {
  it('counts per step what the elements of the step before still need', async () => {
    renderApp(page, withTelematics())
    await ready()

    const names = steps().getAllByRole('listitem').map((row) => within(row).getAllByRole('button')[0].getAttribute('aria-label'))
    expect(names).toEqual([
      'Items: 2 of 2',
      'Assets: 2 of 2',
      'Damage Scenarios: 4 of 7',
      'Impact: 4 of 6',
      'Threat Scenarios: 6 of 6',
      'Attack Paths: 9 of 12',
      'Feasibility: 10 of 12',
      'Treatment: 6 of 9',
    ])
  })

  it('opens the first step with gaps and lists them by item', async () => {
    renderApp(page, withTelematics())
    await ready()

    expect(step(/^Damage Scenarios: 4/)).toHaveAttribute('aria-pressed', 'true')
    const list = findings('Assets without a damage scenario')
    expect(list.getAllByRole('heading', { level: 3 }).map((heading) => heading.textContent)).toEqual(['Headlamp system', 'Telematics unit'])
    expect(list.getByRole('link', { name: /^AS-2 / })).toHaveAttribute('href', '/projects/headlamp/assets/a-02/relations')
    expect(list.queryByRole('link', { name: /^AS-1 / })).not.toBeInTheDocument()
    // Counted as covered, but one of its properties leads to no damage.
    expect(list.getByRole('link', { name: /^AS-6 / })).toHaveTextContent('No damage scenario: Integrity')
  })

  it('shows the gaps of another step with what is missing', async () => {
    const { user } = renderApp(page, withTelematics())
    await ready()

    await user.click(step(/^Impact/))
    expect(rows('Damage scenarios with open ratings')).toEqual([expect.stringMatching(/^DS-1 .*Not rated: Financial$/), expect.stringMatching(/^DS-5 .*Not rated: Financial$/)])
    await user.click(step(/^Treatment/))
    expect(rows('Risks without a decision').map((row) => row?.split(' ')[0])).toEqual(['TS-4', 'TS-7', 'TS-11'])
  })

  it('points out elements without a link in a step that is covered', async () => {
    const { user } = renderApp(page, withTelematics())
    await ready()

    await user.hover(step(/^Threat Scenarios: 2 notes/))
    expect(await screen.findByRole('tooltip')).toHaveTextContent('A threat scenario is not assigned to a damage scenario, or')
    await user.click(step(/^Threat Scenarios: 6/))
    expect(rows('No gaps')).toEqual([expect.stringMatching(/^TS-2 .*Unassigned$/), expect.stringMatching(/^TS-3 .*Unassigned$/)])
  })

  it('points out threat scenarios whose targets do not lead to the linked damage scenario', async () => {
    const api = withTelematics()
    await api.threatScenarios.setTargets('headlamp', 'ts-04', [])
    const { user } = renderApp(page, api)
    await ready()

    // A note only: the damage scenario still has a threat scenario.
    await user.click(step(/^Threat Scenarios: 6 of 6/))
    const link = findings('No gaps').getByRole('link', { name: /^TS-4 / })
    expect(link).toHaveTextContent('Targets do not lead to DS-2')
    expect(link).toHaveAttribute('href', '/projects/headlamp/threat-scenarios/ts-04')
  })

  it('starts with the definition of the items', async () => {
    const api = createMockItemApi()
    await api.items.create('headlamp', { name: 'Gateway', scope_type: 'ITEM', boundary: 'Gateway ECU' })
    renderApp(page, api)
    await ready()

    expect(step(/^Items: 1 of 2/)).toHaveAttribute('aria-pressed', 'true')
    expect(rows('Items with an incomplete definition')).toEqual([expect.stringMatching(/^GatewayMissing: .*unctions, .*nvironment$/)])
  })

  it('links the highest risk to the risk overview', async () => {
    renderApp(page, withTelematics())
    await ready()

    expect(steps().getByRole('link', { name: /^5\s*Highest risk/ })).toHaveAttribute('href', '/projects/headlamp/risk-overview')
  })

  it('starts with the assets and leaves the later steps as not started', async () => {
    const api = createMockItemApi()
    const { id } = await api.items.create('headlamp', gateway)
    await api.items.delete('headlamp', 'i-01')
    renderApp(page, api)
    await ready()

    expect(step(/^Assets: 0 of 1/)).toHaveAttribute('aria-pressed', 'true')
    expect(findings('Items without assets').getByRole('link', { name: 'Gateway' })).toHaveAttribute('href', `/projects/headlamp/items/${id}/assets`)
    expect(steps().getAllByRole('button', { name: /: Not started$/ })).toHaveLength(6)
  })

  it('keeps the damage scenarios as the next step once the assets are defined', async () => {
    const api = createMockItemApi()
    const { id } = await api.items.create('headlamp', gateway)
    await api.items.delete('headlamp', 'i-01')
    await api.content.addAsset('headlamp', id, { name: 'Routing table', properties: ['I'] })
    renderApp(page, api)
    await ready()

    expect(step(/^Damage Scenarios: 0 of 1/)).toHaveAttribute('aria-pressed', 'true')
    expect(step(/^Impact: Not started/)).toBeDisabled()
  })

  it('opens the impact once a category is rated, although no damage scenario is fully rated', async () => {
    const api = createMockItemApi()
    const { analysis } = api.content
    api.content.analysis = async (projectId, id) => {
      const item = await analysis(projectId, id)
      return { ...item, damageScenarios: item.damageScenarios.map((damage) => ({ ...damage, impactRatings: damage.impactRatings.filter((rating) => rating.impact_category === 'SAFETY') })) }
    }
    const { user } = renderApp(page, api)
    await ready()

    await user.click(step(/^Impact: 0 of/))
    expect(rows('Damage scenarios with open ratings')[0]).toMatch(/Not rated: Financial, Operational, Privacy$/)
  })

  it('does not show gaps that come from a failed request', async () => {
    const api = withTelematics()
    const { analysis } = api.content
    api.content.analysis = (projectId, id) => id === 'i-01' ? Promise.reject(new Error('network')) : analysis(projectId, id)
    const { user } = renderApp(page, api)

    expect(await main().findByRole('alert')).toHaveTextContent('could not be loaded')
    expect(main().queryByRole('region', { name: 'Coverage' })).not.toBeInTheDocument()

    api.content.analysis = analysis
    await user.click(main().getByRole('button', { name: 'Retry' }))
    expect(await ready()).toBeInTheDocument()
    expect(main().queryByRole('alert')).not.toBeInTheDocument()
  })

  it('says so when there are no items', async () => {
    const api = createMockItemApi()
    api.items.list = () => Promise.resolve([])
    renderApp(page, api)

    expect(await main().findByText('No items yet.')).toBeInTheDocument()
  })

  it('stays a placeholder in projects without threat scenarios', async () => {
    renderApp('/projects/battery-security')

    expect(await screen.findByText('Coverage: not implemented yet')).toBeInTheDocument()
  })
})
