import { QueryClient, QueryClientProvider } from '@tanstack/react-query'
import { useEffect, useState, type ReactNode } from 'react'
import { ApiProvider, type Api } from './ApiProvider'
import { retryTransient } from './errors'
import { endQuerySession } from './queries/session'

export interface SessionDataOptions {
  api?: Partial<Api>
  createQueryClient?: () => QueryClient
  retry?: typeof retryTransient | false
}

/** Each login owns its query cache, mock services, and mounted pages. */
export function SessionData({ api, retry = retryTransient, createQueryClient, children }: SessionDataOptions & { children: ReactNode }) {
  const [client] = useState(createQueryClient ?? (() => new QueryClient({ defaultOptions: { queries: { retry } } })))
  useEffect(() => () => endQuerySession(client), [client])
  return (
    <QueryClientProvider client={client}>
      <ApiProvider api={api}>{children}</ApiProvider>
    </QueryClientProvider>
  )
}
