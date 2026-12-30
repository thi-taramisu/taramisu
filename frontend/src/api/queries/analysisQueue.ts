import type { QueryClient } from '@tanstack/react-query'

/** Analyses that run at the same time. Each takes many requests, so more of them would all finish at the end and hold up the other requests. */
const LIMIT = 2

type Run = <Result>(task: () => Promise<Result>, signal: AbortSignal) => Promise<Result>

/** Runs tasks in the order they come, `limit` at a time. A task that is aborted while it waits never starts. */
export function createQueue(limit: number): Run {
  const waiting: (() => void)[] = []
  let running = 0

  function startNext() {
    if (running < limit) waiting.shift()?.()
  }

  return (task, signal) => new Promise((resolve, reject) => {
    function abort() {
      const index = waiting.indexOf(start)
      if (index >= 0) waiting.splice(index, 1)
      reject(signal.reason as Error)
    }
    function start() {
      signal.removeEventListener('abort', abort)
      running += 1
      void task().then(resolve, reject).finally(() => {
        running -= 1
        startNext()
      })
    }
    if (signal.aborted) return abort()
    signal.addEventListener('abort', abort, { once: true })
    waiting.push(start)
    startNext()
  })
}

const queues = new WeakMap<QueryClient, Run>()

/** The queue that the analyses of all views share. */
export function analysisQueue(queryClient: QueryClient): Run {
  const queue = queues.get(queryClient) ?? createQueue(LIMIT)
  queues.set(queryClient, queue)
  return queue
}
