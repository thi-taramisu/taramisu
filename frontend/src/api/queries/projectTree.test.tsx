import { QueryClient, QueryClientProvider } from '@tanstack/react-query'
import { renderHook, waitFor } from '@testing-library/react'
import type { ReactNode } from 'react'
import { expect, it, vi } from 'vitest'
import { createMockItemApi } from '@/test/mocks/mockItemApi'
import { ApiProvider } from '../ApiProvider'
import { ApiError, retryTransient } from '../errors'
import { useProjectTree } from './items'

it('does not multiply the retries of a failing item list', async () => {
  const api = createMockItemApi()
  const list = vi.fn<typeof api.items.list>().mockRejectedValue(new ApiError(503, 'Unavailable'))
  api.items.list = list
  const client = new QueryClient({ defaultOptions: { queries: { retry: retryTransient, retryDelay: 0 } } })
  const wrapper = ({ children }: { children: ReactNode }) => (
    <QueryClientProvider client={client}><ApiProvider api={api}>{children}</ApiProvider></QueryClientProvider>
  )

  const { result } = renderHook(() => useProjectTree('headlamp'), { wrapper })

  await waitFor(() => expect(result.current.isError).toBe(true))
  expect(list).toHaveBeenCalledTimes(4)
})
