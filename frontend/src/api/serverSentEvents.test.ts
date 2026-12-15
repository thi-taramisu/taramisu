import { describe, expect, it } from 'vitest'
import { readServerSentEvents, type ServerSentEvent } from './serverSentEvents'

/** A body that arrives in the given chunks. */
function body(...chunks: string[]): ReadableStream<Uint8Array> {
  const encoder = new TextEncoder()
  return new ReadableStream({
    start(controller) {
      for (const chunk of chunks) controller.enqueue(encoder.encode(chunk))
      controller.close()
    },
  })
}

async function all(stream: ReadableStream<Uint8Array>): Promise<ServerSentEvent[]> {
  const events: ServerSentEvent[] = []
  for await (const event of readServerSentEvents(stream)) events.push(event)
  return events
}

describe('readServerSentEvents', () => {
  it('reads named events, skips comments and joins events split across chunks', async () => {
    const events = await all(body('event: step_started\ndata: {"step":1}\n\n: the assistant is working\n\nevent: ans', 'wer\ndata: {"answer":"Hi"}\n', '\n'))

    expect(events).toEqual([
      { name: 'step_started', data: '{"step":1}' },
      { name: 'answer', data: '{"answer":"Hi"}' },
    ])
  })

  it('joins data lines, accepts CRLF and names an unnamed event "message"', async () => {
    expect(await all(body('data: one\r\ndata: two\r\n\r\n'))).toEqual([{ name: 'message', data: 'one\ntwo' }])
  })

  it('drops an event that the stream cut off before its empty line', async () => {
    expect(await all(body('event: answer\ndata: {"answer":'))).toEqual([])
  })
})
