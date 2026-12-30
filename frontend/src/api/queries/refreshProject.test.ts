import { QueryClient, QueryObserver } from '@tanstack/react-query'
import { expect, it, vi } from 'vitest'
import { deferred } from '../../test/deferred'
import { analysisKey, refreshProject } from './refreshProject'

it('restarts an analysis that is loading for the first time, as it may have read the state before the change', async () => {
  const queryClient = new QueryClient({ defaultOptions: { queries: { retry: false } } })
  const first = deferred()
  let assets = ['a-01', 'a-02']
  const load = vi.fn<() => Promise<string[]>>(async () => {
    const read = assets
    if (load.mock.calls.length === 1) await first.promise
    return read
  })
  const observer = new QueryObserver(queryClient, { queryKey: analysisKey('headlamp', 'i-01'), queryFn: load })
  const stop = observer.subscribe(() => {})
  expect(load).toHaveBeenCalledOnce()

  assets = ['a-01']
  await refreshProject(queryClient, 'headlamp')
  first.release()

  await vi.waitFor(() => expect(observer.getCurrentResult()).toMatchObject({ data: ['a-01'], fetchStatus: 'idle' }))
  expect(load).toHaveBeenCalledTimes(2)
  stop()
})
