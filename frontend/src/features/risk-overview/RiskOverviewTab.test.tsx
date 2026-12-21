import { screen, within } from '@testing-library/react'
import { describe, expect, it } from 'vitest'
import { telematicsItem } from '../../test/mocks/data/telematics'
import { createMockItemApi } from '../../test/mocks/mockItemApi'
import { renderApp } from '../../test/renderApp'

const page = '/projects/headlamp/risk-overview'
const withTelematics = () => createMockItemApi(undefined, [telematicsItem()])
const main = () => within(screen.getByRole('main'))
/** Threat scenarios in the order of the list. */
const listed = () => main().getAllByRole('link', { name: /^TS-/ }).map((link) => link.textContent?.split(' ')[0])
const ready = () => main().findByRole('region', { name: 'Risk overview' })

describe('risk overview', () => {
  it('lists the threat scenarios of each item from the highest risk down, with category and treatment', async () => {
    renderApp(page, withTelematics())
    await ready()

    const list = within(main().getByRole('columnheader', { name: 'Treatment' }).closest('table')!)
    expect(list.getAllByRole('rowheader').map((header) => header.textContent)).toEqual(['Headlamp system', 'Telematics unit'])
    expect(listed()).toEqual(['TS-1', 'TS-4', 'TS-5', 'TS-6', 'TS-11', 'TS-7', 'TS-9', 'TS-10', 'TS-8'])
    const cells = (name: RegExp) => within(main().getByRole('link', { name }).closest('tr')!).getAllByRole('cell').map((cell) => cell.textContent).slice(0, 4)
    expect(cells(/^TS-1 /)).toEqual(['4', 'TS-1 Spoofed headlamp command on the CAN bus', 'Safety', 'Reduce'])
    expect(cells(/^TS-4 /)).toEqual(['5', 'TS-4 Manipulated firmware update', 'Safety', 'Open'])
    expect(main().getByRole('link', { name: /^TS-4 / })).toHaveAttribute('href', '/projects/headlamp/threat-scenarios/ts-04/risks')
    expect(main().getByRole('columnheader', { name: 'Assessed risk' })).toBeVisible()
    expect(main().getByRole('link', { name: 'View treatment for TS-4 Manipulated firmware update' })).toHaveAttribute('href', '/projects/headlamp/threat-scenarios/ts-04/treatment')
  })

  it('counts the threat scenarios per field of the matrix and per risk value', async () => {
    renderApp(page, withTelematics())
    await ready()

    expect(main().getByRole('button', { name: 'Severe, Medium: 2 threat scenarios with risk 4' })).toBeInTheDocument()
    expect(main().getByRole('button', { name: 'Major, High: 1 threat scenario with risk 4' })).toBeInTheDocument()
    const levels = main().getAllByRole('button', { name: /^Risk \d:/ }).map((button) => button.textContent)
    // Risk value, then its number of threat scenarios.
    expect(levels).toEqual(['51', '43', '33', '21', '11'])
  })

  it('narrows the list to a field or a risk value and shows everything again', async () => {
    const { user } = renderApp(page, withTelematics())
    await ready()

    const field = main().getByRole('button', { name: /^Severe, Medium:/ })
    await user.click(field)
    expect(field).toHaveAttribute('aria-pressed', 'true')
    expect(listed()).toEqual(['TS-1', 'TS-5'])

    await user.click(main().getByRole('button', { name: /^Risk 5:/ }))
    expect(field).toHaveAttribute('aria-pressed', 'false')
    expect(listed()).toEqual(['TS-4'])
    expect(main().queryByRole('link', { name: 'Headlamp system' })).not.toBeInTheDocument()

    await user.click(main().getByRole('button', { name: 'Show all' }))
    expect(listed()).toHaveLength(9)
    // A second click on the same value removes the filter too.
    await user.click(main().getByRole('button', { name: /^Risk 5:/ }))
    await user.click(main().getByRole('button', { name: /^Risk 5:/ }))
    expect(listed()).toHaveLength(9)
  })

  it('narrows the matrix and the list to open treatments, also together with a risk value', async () => {
    const { user } = renderApp(page, withTelematics())
    await ready()

    const open = main().getByRole('button', { name: 'Treatment open 3' })
    await user.click(open)
    expect(open).toHaveAttribute('aria-pressed', 'true')
    expect(listed()).toEqual(['TS-4', 'TS-11', 'TS-7'])
    expect(main().queryByRole('button', { name: /not rated/ })).not.toBeInTheDocument()
    expect(main().getByRole('button', { name: 'Risk 4: 0 threat scenarios' })).toBeDisabled()

    await user.click(main().getByRole('button', { name: 'Risk 3: 2 threat scenarios' }))
    expect(listed()).toEqual(['TS-11', 'TS-7'])

    await user.click(main().getByRole('button', { name: 'Show all' }))
    expect(open).toHaveAttribute('aria-pressed', 'false')
    expect(listed()).toHaveLength(9)
  })

  it('drops the risk value when none of its threat scenarios has an open treatment', async () => {
    const { user } = renderApp(page, withTelematics())
    await ready()

    await user.click(main().getByRole('button', { name: /^Risk 4:/ }))
    await user.click(main().getByRole('button', { name: /^Treatment open/ }))
    expect(listed()).toEqual(['TS-4', 'TS-11', 'TS-7'])
  })

  it('opens where a risk comes from, but follows the link in the row', async () => {
    const { user } = renderApp(page)
    await ready()

    await user.click(main().getByRole('button', { name: 'Expand TS-1 Spoofed headlamp command on the CAN bus' }))
    expect(main().getByRole('link', { name: /^DS-1 / })).toHaveAttribute('href', '/projects/headlamp/damage-scenarios/ds-01/impact')
    // AP-2 is more feasible than AP-1, so it decides.
    expect(main().getByRole('link', { name: /^AP-2 / })).toHaveAttribute('href', '/projects/headlamp/attack-paths/ap-02/rating')
    expect(main().queryByRole('link', { name: /^AP-1 / })).not.toBeInTheDocument()
    expect(main().getByRole('link', { name: /^AS-1 / })).toBeInTheDocument()

    await user.click(main().getByText('Safety'))
    expect(main().queryByRole('link', { name: /^DS-1 / })).not.toBeInTheDocument()
    await user.click(main().getByRole('link', { name: /^TS-1 / }))
    expect(screen.getByTestId('location')).toHaveTextContent('/projects/headlamp/threat-scenarios/ts-01/risks')
  })

  it('marks the risk values that can still change and explains why', async () => {
    const { user } = renderApp(page, withTelematics())
    await ready()

    const row = (name: RegExp) => within(main().getByRole('link', { name }).closest('tr')!)
    const marked = main().getAllByRole('button', { name: 'Risk can still change' }).map((mark) => within(mark.closest('tr')!).getByRole('link', { name: /^TS-/ }).textContent?.split(' ')[0])
    expect(marked).toEqual(['TS-11', 'TS-9', 'TS-10'])

    await user.hover(row(/^TS-9 /).getByRole('button', { name: 'Risk can still change' }))
    expect(await screen.findByRole('tooltip')).toHaveTextContent('DS-5 is not rated yet for: Financial.')

    // The opened row says the same and links to the missing rating.
    await user.click(main().getByRole('button', { name: /^Expand TS-10 / }))
    const notes = within(main().getByRole('list', { name: 'Notes on the risk values' }))
    expect(notes.getByRole('listitem')).toHaveTextContent('is not rated yet and can raise the feasibility.')
    expect(notes.getByRole('link', { name: /^AP-12 / })).toHaveAttribute('href', '/projects/headlamp/attack-paths/ap-12/rating')
  })

  it('does not mark a risk value that open ratings cannot raise', async () => {
    const api = withTelematics()
    // TS-4 has the highest feasibility already.
    await api.threatScenarios.linkAttackPath('headlamp', 'ts-04', 'ap-12')
    renderApp(page, api)
    await ready()

    expect(within(main().getByRole('link', { name: /^TS-4 / }).closest('tr')!).queryByRole('button', { name: 'Risk can still change' })).not.toBeInTheDocument()
  })

  it('folds the threat scenarios without a risk value at the end of their item', async () => {
    const { user } = renderApp(page)
    await ready()

    expect(listed()).toEqual(['TS-1'])
    await user.click(main().getByRole('button', { name: 'Expand 2 not rated, Headlamp system' }))
    expect(listed()).toEqual(['TS-1', 'TS-2', 'TS-3'])
  })

  it('counts a risk whose damage scenario no target leads to and points it out', async () => {
    const api = withTelematics()
    await api.threatScenarios.setTargets('headlamp', 'ts-04', [])
    const { user } = renderApp(page, api)
    await ready()

    expect(main().getByRole('button', { name: 'Risk 5: 1 threat scenario' })).toBeEnabled()
    const row = within(main().getByRole('link', { name: /^TS-4 / }).closest('tr')!)
    expect(row.getByRole('button', { name: 'Risk can still change' })).toBeInTheDocument()
    await user.click(row.getByRole('button', { name: /^Expand TS-4 / }))
    const notes = within(main().getByRole('list', { name: 'Notes on the risk values' }))
    expect(notes.getByRole('listitem')).toHaveTextContent('is not reached by any target of the threat scenario.')
    expect(notes.getByRole('link', { name: /^DS-2 / })).toHaveAttribute('href', '/projects/headlamp/damage-scenarios/ds-02/relations')
  })

  it('keeps the treatment partly open when a decision names no risk value', async () => {
    const api = createMockItemApi()
    const { analysis } = api.content
    api.content.analysis = async (projectId, id) => {
      const item = await analysis(projectId, id)
      return { ...item, threatScenarios: item.threatScenarios.map((threat) => ({ ...threat, decisions: [{ option: 'REDUCING' as const, riskValueId: null }] })) }
    }
    renderApp(page, api)
    await ready()

    expect(main().getByText('Partly open')).toBeInTheDocument()
    expect(main().getByRole('button', { name: 'Treatment open 1' })).toBeEnabled()
  })

  it('follows the calculated risk when a rating changes', async () => {
    const api = createMockItemApi()
    await api.threatScenarios.unlinkAttackPath('headlamp', 'ts-01', 'ap-02')
    renderApp(page, api)
    await ready()

    // Only AP-1 with a low feasibility is left.
    expect(main().getByRole('button', { name: 'Severe, Low: 1 threat scenario with risk 3' })).toBeInTheDocument()
  })

  it('shows the loaded items next to an error when one cannot be loaded', async () => {
    const api = withTelematics()
    const { analysis } = api.content
    api.content.analysis = (projectId, id) => id === 'i-01' ? Promise.reject(new Error('network')) : analysis(projectId, id)
    const { user } = renderApp(page, api)

    expect(await main().findByRole('alert')).toHaveTextContent('Some risk values could not be loaded.')
    expect(listed()).not.toContain('TS-1')
    expect(listed()).toContain('TS-5')

    api.content.analysis = analysis
    await user.click(main().getByRole('button', { name: 'Retry' }))
    expect(await main().findByRole('link', { name: /^TS-1 / })).toBeInTheDocument()
    expect(main().queryByRole('alert')).not.toBeInTheDocument()
  })

  it('keeps the treatment open until every risk value has a decision', async () => {
    const api = createMockItemApi()
    const { analysis } = api.content
    const decide = (count: number) => {
      api.content.analysis = async (projectId, id) => {
        const item = await analysis(projectId, id)
        return { ...item, threatScenarios: item.threatScenarios.map((threat) => ({
          ...threat, decisions: threat.risks.riskValues.slice(0, count).map((value) => ({ option: 'SHARING' as const, riskValueId: value.id })),
        })) }
      }
    }
    // TS-1 has a risk value for safety and one for operational.
    decide(1)
    const { queryClient } = renderApp(page, api)
    await ready()
    expect(main().getByText('Partly open')).toBeInTheDocument()
    expect(main().getByRole('button', { name: 'Treatment open 1' })).toBeEnabled()

    decide(2)
    await queryClient.invalidateQueries()
    expect(await main().findByText('Share')).toBeInTheDocument()
    expect(main().getByRole('button', { name: 'Treatment open 0' })).toBeDisabled()
  })

  it('says so when there are no threat scenarios', async () => {
    const api = createMockItemApi()
    await api.items.create('battery-security', { name: 'Battery ECU', scope_type: 'ITEM' })
    renderApp('/projects/battery-security/risk-overview', api)

    expect(await main().findByText('No risks yet.')).toBeInTheDocument()
  })
})
