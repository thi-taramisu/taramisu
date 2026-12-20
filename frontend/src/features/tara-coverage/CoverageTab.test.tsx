import { act, screen, waitFor, within } from '@testing-library/react'
import { describe, expect, it } from 'vitest'
import { deferred } from '../../test/deferred'
import { telematicsItem } from '../../test/mocks/data/telematics'
import { createMockItemApi } from '../../test/mocks/mockItemApi'
import { renderApp } from '../../test/renderApp'

const page = '/projects/headlamp'
const gateway = { name: 'Gateway', scope_type: 'ITEM' as const, boundary: 'Gateway ECU', functions: 'Routes messages', operational_environment: 'Passenger car' }
const withTelematics = () => createMockItemApi(undefined, [telematicsItem()])
const main = () => within(screen.getByRole('main'))
const steps = () => within(main().getByRole('region', { name: 'Coverage' }))
/** The button of a step, not the one of its notes ("Assets: 1 note"). */
const step = (name: string) => steps().getByRole('button', { name: new RegExp(`^${name}(?!:)`) })
const findings = (name: string) => within(main().getByRole('region', { name }))
/** The entries of a task of the selected step. */
const rows = (task: string) => findings(task).getAllByRole('listitem').map((row) => row.textContent)
/** Waits until all items are loaded. */
async function ready() {
  const region = await main().findByRole('region', { name: 'Coverage' })
  await waitFor(() => expect(within(region).queryByRole('progressbar')).not.toBeInTheDocument())
  return region
}

describe('coverage', () => {
  it('leads through the five steps of the project list and the treatment with what is open in each', async () => {
    renderApp(page, withTelematics())
    await ready()

    expect(steps().getAllByRole('listitem').map((row) => within(row).getAllByRole('button')[0])).toEqual([
      step('Items 2 Define boundary, functions and operational environment Done'),
      step('Assets 7 Identify assets and their cybersecurity properties Done'),
      step('Damage scenarios 6 Identify damage scenarios and rate their impact 5 open'),
      step('Threat scenarios 12 Identify the threat scenarios behind each damage scenario Done'),
      step('Attack paths 12 Analyse attack paths and rate their feasibility 5 open'),
      step('Treatment Decide how to treat each risk 3 open'),
    ])
  })

  it('opens the first step with gaps and lists them by item', async () => {
    renderApp(page, withTelematics())
    await ready()

    expect(step('Damage scenarios')).toHaveAttribute('aria-pressed', 'true')
    const list = findings('Damage scenarios')
    expect(list.getByText('Next step')).toBeInTheDocument()
    expect(list.getAllByRole('heading', { level: 3 }).map((heading) => heading.textContent)).toEqual([
      'Derive damage scenarios', 'Rate the impact of damage scenarios', 'Review links',
    ])
    expect(findings('Derive damage scenarios').getByText('3 open')).toBeInTheDocument()
    expect(findings('Review links').getByText('1 note')).toBeInTheDocument()
    // The project has several items, so the entries name theirs.
    expect(list.getByRole('link', { name: /^AS-2 / })).toHaveTextContent('Headlamp system')
    expect(list.getByRole('link', { name: /^AS-2 / })).toHaveAttribute('href', '/projects/headlamp/assets/a-02/relations')
    expect(list.queryByRole('link', { name: /^AS-1 / })).not.toBeInTheDocument()
    // Counted as covered, but one of its properties leads to no damage.
    expect(list.getByRole('link', { name: /^AS-6 / })).toHaveTextContent('No damage scenario: Integrity')
  })

  it('lists the open ratings with the step that adds what they rate', async () => {
    const { user } = renderApp(page, withTelematics())
    await ready()

    expect(rows('Derive damage scenarios')).toHaveLength(3)
    expect(rows('Rate the impact of damage scenarios')).toEqual([expect.stringMatching(/^DS-1 .*Missing: Financial$/), expect.stringMatching(/^DS-5 .*Missing: Financial$/)])

    await user.click(step('Attack paths'))
    expect(rows('Derive attack paths')).toHaveLength(3)
    expect(rows('Rate the feasibility of attack paths')).toEqual([expect.stringMatching(/^AP-/), expect.stringMatching(/^AP-/)])

    await user.click(step('Treatment'))
    expect(rows('Select treatment options').map((row) => row?.split(' ')[0])).toEqual(['TS-4', 'TS-7', 'TS-11'])
    // The Treatment tab is a placeholder until #356.
    expect(findings('Select treatment options').getByRole('link', { name: /^TS-4 / })).toHaveAttribute('href', `${page}/threat-scenarios/ts-04/risks`)
  })

  it('points out elements without a link in a step that is covered', async () => {
    const { user } = renderApp(page, withTelematics())
    await ready()

    await user.hover(steps().getByRole('button', { name: 'Threat scenarios: 2 notes' }))
    expect(await screen.findByRole('tooltip')).toHaveTextContent('A threat scenario is not assigned to a damage scenario, or')
    await user.click(step('Threat scenarios'))
    expect(rows('Review links')).toEqual([expect.stringMatching(/^TS-2 .*Unassigned$/), expect.stringMatching(/^TS-3 .*Unassigned$/)])
  })

  it('points out threat scenarios whose targets do not lead to the linked damage scenario', async () => {
    const api = withTelematics()
    await api.threatScenarios.setTargets('headlamp', 'ts-04', [])
    const { user } = renderApp(page, api)
    await ready()

    // A note only: the damage scenario still has a threat scenario.
    await user.click(step('Threat scenarios'))
    const link = findings('Review links').getByRole('link', { name: /^TS-4 / })
    expect(link).toHaveTextContent('Targets do not lead to DS-2')
    expect(link).toHaveAttribute('href', '/projects/headlamp/threat-scenarios/ts-04')
  })

  it('starts with the definition of the items', async () => {
    const api = createMockItemApi()
    await api.items.create('headlamp', { name: 'Gateway', scope_type: 'ITEM', boundary: 'Gateway ECU' })
    renderApp(page, api)
    await ready()

    expect(step('Items 2 Define boundary, functions and operational environment 1 open')).toHaveAttribute('aria-pressed', 'true')
    expect(rows('Complete item definitions')).toEqual([expect.stringMatching(/^Gateway.*Missing: .*unctions, .*nvironment$/)])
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

    expect(step('Assets')).toHaveAttribute('aria-pressed', 'true')
    expect(findings('Identify assets').getByRole('link', { name: 'Gateway' })).toHaveAttribute('href', `/projects/headlamp/items/${id}/assets`)
    expect(steps().getAllByRole('button', { name: /Not started$/ })).toHaveLength(4)
  })

  it('keeps the damage scenarios as the next step once the assets are defined', async () => {
    const api = createMockItemApi()
    const { id } = await api.items.create('headlamp', gateway)
    await api.items.delete('headlamp', 'i-01')
    await api.content.addAsset('headlamp', id, { name: 'Routing table', properties: ['I'] })
    const { user } = renderApp(page, api)
    await ready()

    expect(step('Damage scenarios')).toHaveAttribute('aria-pressed', 'true')
    // The order is a suggestion, so a later step can be opened; it says why it is empty.
    await user.click(step('Threat scenarios .* Not started'))
    expect(findings('Threat scenarios').getByText('No open work yet. Prerequisite: Damage scenarios.')).toBeInTheDocument()
    await user.click(step('Assets'))
    await user.click(findings('Assets').getByRole('button', { name: 'Continue with Damage scenarios' }))
    expect(step('Damage scenarios')).toHaveAttribute('aria-pressed', 'true')
  })

  it('names the categories that are still open once one is rated', async () => {
    const api = createMockItemApi()
    const { analysis } = api.content
    api.content.analysis = async (projectId, id) => {
      const item = await analysis(projectId, id)
      return { ...item, damageScenarios: item.damageScenarios.map((damage) => ({ ...damage, impactRatings: damage.impactRatings.filter((rating) => rating.impact_category === 'SAFETY') })) }
    }
    const { user } = renderApp(page, api)
    await ready()

    await user.click(step('Damage scenarios'))
    expect(rows('Rate the impact of damage scenarios').find((row) => row?.startsWith('DS-1'))).toMatch(/Missing: Financial, Operational, Privacy$/)
  })

  it('shows all steps in an empty project and starts with the first item', async () => {
    renderApp('/projects/battery-security')
    await ready()

    expect(step('Items .* 1 open')).toHaveAttribute('aria-pressed', 'true')
    expect(steps().getAllByRole('button', { name: /Not started$/ })).toHaveLength(5)
    expect(findings('Items').getByRole('button', { name: 'Define the first item' })).toBeInTheDocument()
  })

  it('asks for the cybersecurity properties of an asset before its damage scenario', async () => {
    const api = createMockItemApi()
    const { analysis } = api.content
    api.content.analysis = async (projectId, id) => {
      const item = await analysis(projectId, id)
      return { ...item, assets: item.assets.map((asset) => asset.id === 'a-02' ? { ...asset, properties: [] } : asset) }
    }
    const { user } = renderApp(page, api)
    await ready()

    expect(step('Assets')).toHaveAttribute('aria-pressed', 'true')
    expect(findings('Declare cybersecurity properties').getByRole('link', { name: /^AS-2 / })).toHaveAttribute('href', `${page}/assets/a-02`)
    await user.click(step('Damage scenarios'))
    expect(findings('Damage scenarios').queryByRole('link', { name: /^AS-2 / })).not.toBeInTheDocument()
  })

  it('has nothing to treat if all impacts are omitted', async () => {
    const api = createMockItemApi()
    const { analysis } = api.content
    const omitted = (['SAFETY', 'FINANCIAL', 'OPERATIONAL', 'PRIVACY'] as const).map((category) => ({ id: category, impact_category: category, rating_value: 'OMITTED' as const }))
    api.content.analysis = async (projectId, id) => {
      const { assets: [asset], damageScenarios: [damage], threatScenarios: [threat], attackPaths: [path], ...item } = await analysis(projectId, id)
      return {
        ...item, assets: [asset], attackPaths: [{ ...path, rated: true }], damageScenarios: [{ ...damage, impactRatings: omitted }],
        threatScenarios: [{ ...threat, decisions: [], risks: { ...threat.risks, riskValues: [], damageScenarios: threat.risks.damageScenarios.map((entry) => ({ ...entry, impactRatings: omitted })) } }],
      }
    }
    const { user } = renderApp(page, api)
    await ready()

    await user.click(step('Treatment .* Not needed'))
    expect(findings('Treatment').getByText('There is no risk to treat.')).toBeInTheDocument()
  })

  it('shortens a long list until all entries are wanted', async () => {
    const api = createMockItemApi()
    const { analysis } = api.content
    api.content.analysis = async (projectId, id) => ({
      ...await analysis(projectId, id),
      damageScenarios: [], assets: Array.from({ length: 9 }, (_, index) => ({ id: `a-${index}`, code: `AS-${index}`, name: 'Asset', properties: ['I' as const] })),
    })
    const { user } = renderApp(page, api)
    await ready()

    expect(rows('Derive damage scenarios')).toHaveLength(5)
    await user.click(main().getByRole('button', { name: 'Show all 9' }))
    expect(rows('Derive damage scenarios')).toHaveLength(9)
  })

  it('fills the steps in item by item and calls none done or next before it is certain', async () => {
    const api = withTelematics()
    const { analysis } = api.content
    const gates = new Map([['i-01', deferred()], ['i-02', deferred()]])
    api.content.analysis = async (projectId, id) => {
      await gates.get(id)?.promise
      return analysis(projectId, id)
    }
    renderApp(page, api)

    expect(await main().findByRole('progressbar')).toHaveAttribute('aria-valuetext', '0 of 2 items loaded')
    expect(steps().getAllByRole('button', { name: /Loading…$/ })).toHaveLength(6)
    expect(main().queryByRole('button', { name: 'Define the first item' })).not.toBeInTheDocument()

    await act(async () => { gates.get('i-01')?.release(); await Promise.resolve() })
    await waitFor(() => expect(main().getByRole('progressbar')).toHaveAttribute('aria-valuetext', '1 of 2 items loaded'))
    expect(step('Items .* Loading…')).toHaveAttribute('aria-pressed', 'true')
    expect(step('Damage scenarios .* open')).toBeInTheDocument()
    expect(steps().queryByRole('button', { name: /(Done|Not started|Not needed)$/ })).not.toBeInTheDocument()
    expect(main().queryByText('Next step')).not.toBeInTheDocument()
    expect(steps().queryByRole('link', { name: /Highest risk/ })).not.toBeInTheDocument()

    await act(async () => { gates.get('i-02')?.release(); await Promise.resolve() })
    await ready()
    expect(step('Items .* Done')).toBeInTheDocument()
    expect(step('Damage scenarios .* 5 open')).toHaveAttribute('aria-pressed', 'true')
    expect(steps().getByRole('link', { name: /Highest risk/ })).toBeInTheDocument()
  })

  it('keeps the step that was selected while the items were loading', async () => {
    const api = withTelematics()
    const { analysis } = api.content
    const gate = deferred()
    api.content.analysis = async (projectId, id) => {
      await gate.promise
      return analysis(projectId, id)
    }
    const { user } = renderApp(page, api)
    await main().findByRole('progressbar')
    await user.click(step('Attack paths'))

    gate.release()
    await ready()
    expect(step('Attack paths')).toHaveAttribute('aria-pressed', 'true')
  })

  it('keeps what is loaded if an item fails, without calling a step done', async () => {
    const api = withTelematics()
    const { analysis } = api.content
    api.content.analysis = (projectId, id) => id === 'i-01' ? Promise.reject(new Error('network')) : analysis(projectId, id)
    const { user } = renderApp(page, api)

    expect(await main().findByRole('alert')).toHaveTextContent('Some items could not be loaded')
    expect(main().getByRole('progressbar')).toHaveAttribute('aria-valuetext', '1 of 2 items loaded')
    expect(step('Items .* Unknown')).toBeInTheDocument()
    expect(step('Damage scenarios .* open')).toBeInTheDocument()
    expect(steps().queryByRole('button', { name: /(Done|Not started|Loading…)$/ })).not.toBeInTheDocument()
    expect(steps().queryByRole('link', { name: /Highest risk/ })).not.toBeInTheDocument()

    api.content.analysis = analysis
    await user.click(main().getByRole('button', { name: 'Retry' }))
    await ready()
    expect(main().queryByRole('alert')).not.toBeInTheDocument()
    expect(step('Items .* Done')).toBeInTheDocument()
  })

  it('shows only the error if nothing could be loaded', async () => {
    const api = withTelematics()
    api.content.analysis = () => Promise.reject(new Error('network'))
    renderApp(page, api)

    expect(await main().findByRole('alert')).toHaveTextContent('could not be loaded')
    expect(main().queryByRole('region', { name: 'Coverage' })).not.toBeInTheDocument()
  })

  it('shows the steps before the tree is loaded and analyses the items after it', async () => {
    const api = withTelematics()
    const { children, analysis } = api.content
    const tree = deferred()
    const analysed: string[] = []
    api.content.children = async (projectId, id) => {
      await tree.promise
      return children(projectId, id)
    }
    api.content.analysis = (projectId, id) => {
      analysed.push(id)
      return analysis(projectId, id)
    }
    renderApp(page, api)

    expect(await main().findByRole('progressbar')).toHaveAttribute('aria-valuetext', '0 of 2 items loaded')
    expect(analysed).toEqual([])
    tree.release()
    await ready()
    expect(analysed).toEqual(['i-01', 'i-02'])
  })
})
