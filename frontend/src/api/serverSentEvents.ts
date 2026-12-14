/** One server-sent event: its name ("message" when the server names none) and its data. */
export interface ServerSentEvent {
  name: string
  data: string
}

/**
 * Reads the events of a `text/event-stream` body as they arrive, by the rules of the HTML standard: an empty line
 * ends an event, lines starting with ":" are comments, several data lines are joined with newlines. EventSource
 * cannot send a POST with a body or an Authorization header, so the stream is read from fetch.
 */
export async function* readServerSentEvents(body: ReadableStream<Uint8Array>): AsyncGenerator<ServerSentEvent> {
  const reader = body.getReader()
  const decoder = new TextDecoder()
  let buffer = ''
  let name = ''
  let data: string[] = []
  try {
    for (;;) {
      const { done, value } = await reader.read()
      buffer += done ? decoder.decode() : decoder.decode(value, { stream: true })
      const lines = buffer.split(/\r\n|\r|\n/)
      // The last part has no line end yet, unless the stream ended.
      buffer = done ? '' : (lines.pop() ?? '')
      for (const line of lines) {
        if (line === '') {
          if (data.length) yield { name: name || 'message', data: data.join('\n') }
          name = ''
          data = []
        } else if (!line.startsWith(':')) {
          const colon = line.indexOf(':')
          const field = colon < 0 ? line : line.slice(0, colon)
          const text = colon < 0 ? '' : line.slice(colon + 1).replace(/^ /, '')
          if (field === 'event') name = text
          else if (field === 'data') data.push(text)
        }
      }
      if (done) return
    }
  } finally {
    reader.releaseLock()
  }
}
