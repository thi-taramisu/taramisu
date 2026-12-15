import { notifications } from '@/test/notifications'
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
    expect((await notifications().findAllByText(/^Impact ratings saved$/)).at(-1)).toBeVisible()
    expect(attempt).toBe(2)
  })

  it.each([412, 428])('does not adopt freshly loaded versions after a %s concurrency conflict', async (status) => {
    const api = createMockItemApi()
    const load = api.damageScenarios.impactRatings
    let attempt = 0
    api.damageScenarios.impactRatings = async (...args) => (await load(...args)).map((row) => ({ ...row, version: attempt ? 2 : 1 }))
    api.damageScenarios.updateImpactRatings = async (_projectId, _id, body) => {
      attempt++
      expect(body.find((row) => row.impact_category === 'SAFETY')?.expectedVersion).toBe(1)
      throw new ApiError(status, 'Stale version')
    }
    const { user } = renderApp(`${page}/impact`, api)
    await screen.findByRole('radiogroup', { name: 'Safety' })
    await user.click(radio('Safety', 'Major'))
    await user.click(screen.getByRole('button', { name: 'Save' }))
    expect(await screen.findByRole('alert')).toHaveTextContent('Reload')
    await user.click(screen.getByRole('button', { name: 'Save' }))
    await waitFor(() => expect(attempt).toBe(2))
  })

  it('keeps edits made during a save and uses the returned versions on the next save', async () => {
    const api = createMockItemApi()
    const load = api.damageScenarios.impactRatings
    const save = api.damageScenarios.updateImpactRatings
    let release!: () => void
    const pending = new Promise<void>((resolve) => { release = resolve })
    let attempt = 0
    const versions: (number | undefined)[] = []
    api.damageScenarios.impactRatings = async (...args) => (await load(...args)).map((row) => ({ ...row, version: attempt ? 2 : 1 }))
    api.damageScenarios.updateImpactRatings = async (projectId, id, body) => {
      attempt++
      if (attempt === 1) await pending
      versions.push(body.find((row) => row.impact_category === 'SAFETY')?.expectedVersion)
      return (await save(projectId, id, body)).map((row) => ({ ...row, version: attempt + 1 }))
    }
    const { user } = renderApp(`${page}/impact`, api)
    await screen.findByRole('radiogroup', { name: 'Safety' })
    await user.click(radio('Safety', 'Major'))
    await user.click(screen.getByRole('button', { name: 'Save' }))
    await waitFor(() => expect(attempt).toBe(1))
    await user.click(radio('Safety', 'Severe'))
    release()
    await waitFor(() => expect(screen.getByRole('button', { name: 'Save' })).toBeEnabled())
    expect(radio('Safety', 'Severe')).toBeChecked()
    await user.click(screen.getByRole('button', { name: 'Save' }))
    expect((await notifications().findAllByText(/^Impact ratings saved$/)).at(-1)).toBeVisible()
    expect(attempt).toBe(2)
    expect(versions).toEqual([1, 2])
  })

})
