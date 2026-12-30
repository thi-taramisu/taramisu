import { describe, expect, it, vi } from 'vitest'
import { deferred } from '../../test/deferred'
import { createQueue } from './analysisQueue'

const signal = () => new AbortController().signal
const flush = () => new Promise((resolve) => setTimeout(resolve))

describe('analysis queue', () => {
  it('starts the next task in order once one is finished, even if that one failed', async () => {
    const run = createQueue(1)
    const first = deferred()
    const started: string[] = []
    const failed = run(async () => { started.push('a'); await first.promise; throw new Error('network') }, signal())
    const second = run(() => { started.push('b'); return Promise.resolve('b') }, signal())
    const third = run(() => { started.push('c'); return Promise.resolve('c') }, signal())
    expect(started).toEqual(['a'])

    first.release()
    await expect(failed).rejects.toThrow('network')
    await expect(Promise.all([second, third])).resolves.toEqual(['b', 'c'])
    expect(started).toEqual(['a', 'b', 'c'])
  })

  it('runs no more tasks at the same time than the limit', async () => {
    const run = createQueue(2)
    const gates = [deferred(), deferred(), deferred()]
    const tasks = gates.map((gate) => vi.fn<() => Promise<void>>(() => gate.promise))
    const all = Promise.all(tasks.map((task) => run(task, signal())))
    expect(tasks.map((task) => task.mock.calls.length)).toEqual([1, 1, 0])

    gates[1].release()
    await flush()
    expect(tasks[2]).toHaveBeenCalledOnce()
    gates[0].release()
    gates[2].release()
    await all
  })

  it('never starts a task that is aborted while it waits', async () => {
    const run = createQueue(1)
    const first = deferred()
    const running = run(() => first.promise, signal())
    const left = new AbortController()
    const task = vi.fn<() => Promise<void>>(() => Promise.resolve())
    const waiting = run(task, left.signal)

    left.abort()
    await expect(waiting).rejects.toThrow('aborted')
    first.release()
    await running
    await flush()
    expect(task).not.toHaveBeenCalled()
  })
})
