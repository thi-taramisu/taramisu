import { screen, within, waitFor } from '@testing-library/react'
import { describe, expect, it } from 'vitest'
import { ApiError } from '../../api/errors'
import { createMockItemApi } from '../../api/mocks/mockItemApi'
import { renderApp } from '../../test/renderApp'

const page = '/projects/headlamp/damage-scenarios/ds-01'
const radio = (name: string, rating: string) => within(screen.getByRole('radiogroup', { name })).getByRole('radio', { name: rating })

describe('impact save recovery', () => {
  it('reloads persisted versions after a partial save and keeps the draft for retry', async () => {
    const api = createMockItemApi()
    const load = api.damageScenarios.impactRatings
    const save = api.damageScenarios.updateImpactRatings
    let attempt = 0
    let reloaded = false
    api.damageScenarios.impactRatings = async (...args) => {
      const rows = await load(...args)
      if (attempt > 0) reloaded = true
      return rows.map((row) => ({ ...row, version: attempt > 0 ? 2 : 1 }))
    }
    api.damageScenarios.updateImpactRatings = async (projectId, id, body) => {
      attempt++
      if (attempt === 1) {
        await save(projectId, id, body.filter((row) => row.impact_category === 'SAFETY'))
        throw new Error('Second category failed')
      }
      expect(body.filter((row) => row.expectedVersion !== undefined).every((row) => row.expectedVersion === 2)).toBe(true)
      return save(projectId, id, body)
    }
    const { user } = renderApp(`${page}/impact`, api)
    await screen.findByRole('radiogroup', { name: 'Safety' })
    await user.click(radio('Safety', 'Major'))
    await user.click(radio('Financial', 'Negligible'))
    await user.click(screen.getByRole('button', { name: 'Save' }))
    await screen.findByRole('alert')
    await waitFor(() => expect(reloaded).toBe(true))
    expect(radio('Safety', 'Major')).toBeChecked()
    expect(radio('Financial', 'Negligible')).toBeChecked()
    await user.click(screen.getByRole('button', { name: 'Save' }))
    expect(await screen.findByText('Saved.')).toBeVisible()
    expect(attempt).toBe(2)
  })

  it('does not adopt freshly loaded versions after a concurrency conflict', async () => {
    const api = createMockItemApi()
    const load = api.damageScenarios.impactRatings
    let attempt = 0
    api.damageScenarios.impactRatings = async (...args) => (await load(...args)).map((row) => ({ ...row, version: attempt ? 2 : 1 }))
    api.damageScenarios.updateImpactRatings = async (_projectId, _id, body) => {
      attempt++
      expect(body.find((row) => row.impact_category === 'SAFETY')?.expectedVersion).toBe(1)
      throw new ApiError(412, 'Stale version')
    }
    const { user } = renderApp(`${page}/impact`, api)
    await screen.findByRole('radiogroup', { name: 'Safety' })
    await user.click(radio('Safety', 'Major'))
    await user.click(screen.getByRole('button', { name: 'Save' }))
    expect(await screen.findByRole('alert')).toHaveTextContent('Reload')
    await user.click(screen.getByRole('button', { name: 'Save' }))
    await waitFor(() => expect(attempt).toBe(2))
  })

})
