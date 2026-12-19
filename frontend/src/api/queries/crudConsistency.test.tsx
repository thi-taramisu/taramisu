import { MemoryRouter } from 'react-router-dom'
import { QueryClient, useQuery } from '@tanstack/react-query'
import { act, renderHook, waitFor } from '@testing-library/react'
import type { ReactNode } from 'react'
import { describe, expect, it, vi } from 'vitest'
import { AuthContext, defaultAuthContext, type AuthContextValue } from '@/auth/useAuth'
import { SessionData } from '../SessionData'
import { createMockItemApi } from '@/test/mocks/mockItemApi'
import { createMockProjectApi } from '@/test/mocks/mockProjectApi'
import type { ProjectRole } from '../models/project'
import { useProjectAccess } from './projects'
import { ApiError } from '../errors'
import {
  useCreateAttackPath,
  useCreateThreatScenario,
  useDamageScenario,
  useImpactRatings,
  useItemUnassigned,
  useSetAttackPathThreatLink,
  useSetThreatDamageLink,
  useThreatScenarioRelations,
  useUpdateDamageScenario,
  useUpdateImpactRatings,
} from './items'

function setup() {
  const client = new QueryClient({ defaultOptions: { queries: { retry: false } } })
  const api = createMockItemApi()
  const projects = createMockProjectApi()
  let auth: AuthContextValue = {
    ...defaultAuthContext, status: 'authenticated', accessToken: 'token',
    user: { sub: 'first-user', name: 'First user', email: 'first@example.test' },
  }
  function wrapper({ children }: { children: ReactNode }) {
    return <AuthContext.Provider value={auth}>
      <MemoryRouter>
        <SessionData key={auth.dataSession} api={{ ...api, projects }} createQueryClient={() => auth.dataSession === 0 ? client : new QueryClient()}>
          {children}
        </SessionData>
      </MemoryRouter>
    </AuthContext.Provider>
  }
  function setAuth(value: Partial<AuthContextValue>) {
    auth = { ...auth, ...value, dataSession: auth.dataSession + 1 }
  }
  return { client, api, wrapper, setAuth }
}

/** Saves the link, then fails once as when the following read does. */
function failAfterSaving(link: (projectId: string, id: string, otherId: string) => Promise<unknown>) {
  return vi.fn<(projectId: string, id: string, otherId: string) => Promise<never>>()
    .mockImplementationOnce(async (...args) => { await link(...args); throw new ApiError(500, 'server') })
    .mockImplementation(link as never)
}

describe('CRUD consistency', () => {
  it.each<[ProjectRole, boolean]>([['OWNER', true], ['EDITOR', true], ['VIEWER', false], ['REVIEWER', false]])(
    '%s has the expected analysis-content permissions', async (role, allowed) => {
      const { client, wrapper } = setup()
      client.setQueryData(['projects', 'headlamp', 'details'], { role, archived: false })
      const { result } = renderHook(() => useProjectAccess('headlamp'), { wrapper })
      expect(result.current.canEdit).toBe(allowed)
    },
  )

  it('keeps archived content read-only even for an owner', () => {
    const { client, wrapper } = setup()
    client.setQueryData(['projects', 'headlamp', 'details'], { role: 'OWNER', archived: true })
    const { result } = renderHook(() => useProjectAccess('headlamp'), { wrapper })
    expect(result.current.canEdit).toBe(false)
  })

  it('keeps the saved scenario available when the background reload fails', async () => {
    const { api, wrapper } = setup()
    const get = api.damageScenarios.get
    api.damageScenarios.get = vi.fn<typeof get>().mockImplementationOnce(get).mockRejectedValue(new Error('offline'))
    const { result } = renderHook(() => ({
      query: useDamageScenario('headlamp', 'ds-01'), update: useUpdateDamageScenario('headlamp', 'ds-01'),
    }), { wrapper })
    await waitFor(() => expect(result.current.query.isSuccess).toBe(true))
    await act(() => result.current.update.mutateAsync({ title: 'Saved title' }))
    await waitFor(() => expect(result.current.query.isError).toBe(true))
    expect(result.current.query.data?.title).toBe('Saved title')
    expect(result.current.update.isSuccess).toBe(true)
  })

  it('keeps saved impact ratings when the background reload fails', async () => {
    const { api, wrapper } = setup()
    const load = api.damageScenarios.impactRatings
    api.damageScenarios.impactRatings = vi.fn<typeof load>().mockImplementationOnce(load).mockRejectedValue(new Error('offline'))
    const { result } = renderHook(() => ({
      query: useImpactRatings('headlamp', 'ds-01'), update: useUpdateImpactRatings('headlamp', 'ds-01'),
    }), { wrapper })
    await waitFor(() => expect(result.current.query.isSuccess).toBe(true))
    await act(() => result.current.update.mutateAsync([{
      impact_category: 'SAFETY', rating_value: 'SEVERE', is_omitted_by_pm_15_07: false,
      omission_or_rating_rationale: 'Burn injuries', reused_from_functional_safety: false,
    }]))
    await waitFor(() => expect(result.current.query.isError).toBe(true))
    expect(result.current.query.data).toEqual(expect.arrayContaining([
      expect.objectContaining({ impact_category: 'SAFETY', rating_value: 'SEVERE' }),
    ]))
    expect(result.current.update.isSuccess).toBe(true)
  })

  it.each(['logout', 'account switch'])('clears mounted private data and cancels pending loads on %s', async (change) => {
    const { client, wrapper, setAuth } = setup()
    client.setQueryData(['project-list'], ['private project'])
    client.setQueryData(['projects', 'private', 'damage-scenarios', 'ds-1', 'impact'], ['private rating'])
    client.setQueryData(['public-status'], 'healthy')
    let finish!: (value: string) => void
    const { result, rerender } = renderHook(() => useQuery({
      queryKey: ['projects', 'private', 'damage-scenarios', 'ds-1'],
      queryFn: () => new Promise<string>((resolve) => { finish = resolve }),
      enabled: false,
    }), { wrapper })
    client.setQueryData(['projects', 'private', 'damage-scenarios', 'ds-1'], 'private scenario')
    await waitFor(() => expect(result.current.data).toBe('private scenario'))
    let pending!: Promise<unknown>
    act(() => { pending = result.current.refetch() })
    await waitFor(() => expect(finish).toBeTypeOf('function'))
    setAuth(change === 'logout'
      ? { status: 'unauthenticated', user: null, accessToken: null }
      : { user: { sub: 'second-user', name: 'Second', email: 'second@example.test' } })
    rerender()
    await waitFor(() => expect(result.current.data).toBeUndefined())
    await act(async () => { finish('late private response'); await pending })
    expect(client.getQueriesData({ queryKey: ['projects'] }).every(([, data]) => data === undefined)).toBe(true)
    expect(client.getQueryData(['project-list'])).toBeUndefined()
    expect(client.getQueryData(['public-status'])).toBeUndefined()
    expect(result.current.data).toBeUndefined()
  })

  it.each(['threat scenario', 'attack path'])('shows a new %s that could be neither linked nor deleted again', async (type) => {
    const { api, wrapper } = setup()
    const threat = type === 'threat scenario'
    const body = { item_definition_id: 'i-01', title: 'Left over' }
    if (threat) {
      const { create } = api.threatScenarios
      api.threatScenarios.create = async () => { await create('headlamp', { ...body, damage_scenario_ids: [] }); throw new ApiError(500, 'server') }
    } else {
      const { create } = api.attackPaths
      api.attackPaths.create = async () => { await create('headlamp', { ...body, threat_scenario_ids: [] }); throw new ApiError(500, 'server') }
    }
    const { result } = renderHook(() => ({
      unassigned: useItemUnassigned('headlamp', 'i-01'), threat: useCreateThreatScenario('headlamp'), path: useCreateAttackPath('headlamp'),
    }), { wrapper })
    await waitFor(() => expect(result.current.unassigned.isSuccess).toBe(true))

    const created = () => threat
      ? result.current.threat.mutateAsync({ ...body, damage_scenario_ids: ['ds-01'] })
      : result.current.path.mutateAsync({ ...body, threat_scenario_ids: ['ts-01'] })
    await act(() => expect(created()).rejects.toMatchObject({ status: 500 }))
    await waitFor(() => expect(result.current.unassigned.data?.map((node) => node.name)).toContain('Left over'))
  })

  describe('a link that is saved although reading the relations afterwards failed', () => {
    it('is taken as done when the threat scenario is linked again', async () => {
      const { api, wrapper } = setup()
      const ds = await api.damageScenarios.create('headlamp', { item_definition_id: 'i-01', title: 'Glare', asset_properties: [] })
      api.threatScenarios.linkDamageScenario = failAfterSaving(api.threatScenarios.linkDamageScenario)
      const { result } = renderHook(() => ({ query: useThreatScenarioRelations('headlamp', 'ts-01'), link: useSetThreatDamageLink('headlamp', 'ts-01') }), { wrapper })
      await waitFor(() => expect(result.current.query.isSuccess).toBe(true))

      await act(() => expect(result.current.link.mutateAsync({ id: ds.id, linked: true })).rejects.toMatchObject({ status: 500 }))
      // The view shows the saved link even without another try.
      await waitFor(() => expect(result.current.query.data?.damageScenarios.map((d) => d.id)).toContain(ds.id))
      await act(() => result.current.link.mutateAsync({ id: ds.id, linked: true }))
      expect((await api.threatScenarios.relations('headlamp', 'ts-01')).damageScenarios.filter((d) => d.id === ds.id)).toHaveLength(1)
    })

    it('is taken as done when the attack path is linked again', async () => {
      const { api, wrapper } = setup()
      const path = await api.attackPaths.create('headlamp', { item_definition_id: 'i-01', title: 'Inject', threat_scenario_ids: [] })
      api.attackPaths.linkThreatScenario = failAfterSaving(api.attackPaths.linkThreatScenario)
      const { result } = renderHook(() => useSetAttackPathThreatLink('headlamp', path.id), { wrapper })

      await act(() => expect(result.current.mutateAsync({ id: 'ts-01', linked: true })).rejects.toMatchObject({ status: 500 }))
      await act(() => result.current.mutateAsync({ id: 'ts-01', linked: true }))
      expect((await api.attackPaths.relations('headlamp', path.id)).threatScenarios.map((t) => t.id)).toEqual(['ts-01'])
    })

    it('still reports a 409 for another reason, e.g. an archived project', async () => {
      const { api, wrapper } = setup()
      const ds = await api.damageScenarios.create('headlamp', { item_definition_id: 'i-01', title: 'Glare', asset_properties: [] })
      api.threatScenarios.linkDamageScenario = () => Promise.reject(new ApiError(409, 'project is archived'))
      const { result } = renderHook(() => useSetThreatDamageLink('headlamp', 'ts-01'), { wrapper })

      await act(() => expect(result.current.mutateAsync({ id: ds.id, linked: true })).rejects.toMatchObject({ status: 409 }))
    })
  })
})
