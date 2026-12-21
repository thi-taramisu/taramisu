import { QueryClient, QueryClientProvider } from '@tanstack/react-query'
import { act, renderHook, waitFor } from '@testing-library/react'
import type { ReactNode } from 'react'
import { expect, it, vi } from 'vitest'
import { createMockItemApi } from '@/test/mocks/mockItemApi'
import { deferred } from '@/test/deferred'
import { ApiProvider } from '../ApiProvider'
import { ApiError, retryTransient } from '../errors'
import { useCreateItem, useDeleteItem, useProjectTree, useUpdateItem } from './items'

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

it.each(['create', 'rename', 'delete'] as const)('refreshes the item tree after %s while an older list request is pending', async (operation) => {
  const api = createMockItemApi()
  const originalList = api.items.list
  const projectId = 'headlamp'
  const itemId = 'i-01'
  const originalItems = structuredClone(await originalList(projectId))
  const stale = deferred()
  const list = vi.fn<typeof originalList>(originalList)
    .mockImplementationOnce(originalList)
    .mockImplementationOnce(async () => {
      await stale.promise
      return originalItems
    })
  api.items.list = list
  const client = new QueryClient({ defaultOptions: { queries: { retry: false } } })
  const wrapper = ({ children }: { children: ReactNode }) => (
    <QueryClientProvider client={client}><ApiProvider api={api}>{children}</ApiProvider></QueryClientProvider>
  )
  const { result } = renderHook(() => ({
    tree: useProjectTree(projectId),
    create: useCreateItem(projectId),
    rename: useUpdateItem(projectId, itemId),
    delete: useDeleteItem(projectId, itemId),
  }), { wrapper })

  await waitFor(() => expect(result.current.tree.isSuccess).toBe(true))
  act(() => { void client.invalidateQueries({ queryKey: ['projects', projectId, 'tree'], exact: true }) })
  await waitFor(() => expect(list).toHaveBeenCalledTimes(2))

  try {
    act(() => {
      if (operation === 'create') result.current.create.mutate({ name: 'Second item', scope_type: 'ITEM' })
      if (operation === 'rename') result.current.rename.mutate({ body: { name: 'Renamed item' } })
      if (operation === 'delete') result.current.delete.mutate(undefined)
    })
    await waitFor(() => expect(list).toHaveBeenCalledTimes(3))
    await act(() => stale.release())
    const updatedItems = await originalList(projectId)
    await waitFor(() => {
      expect(result.current.tree.data?.map(({ id, name }) => ({ id, name })))
        .toEqual(updatedItems.map(({ id, name }) => ({ id, name })))
    })
  } finally {
    stale.release()
  }
})
