import { http, HttpResponse } from 'msw'
import { setupServer } from 'msw/node'

/**
 * MSW server for the test suite: the network boundary is the only thing
 * mocked, so `apiFetch`, the `lib/*` clients and the stores run for real.
 * Default handlers answer requests every test needs; tests add their own
 * with `server.use(...)` (reset after each test). A request no handler
 * matches fails the test (`onUnhandledFrame: 'error'` in setup.ts).
 */
export const server = setupServer(
  http.get('/api/auth/csrf/', () => HttpResponse.json({ csrfToken: 'test-csrf-token' })),
)

/** A request the code under test sent, as seen at the network boundary. */
export interface RecordedRequest {
  method: string
  /** Path without the `/api` prefix, e.g. `/workspaces/w1/activate/`. */
  path: string
  headers: Headers
}

/**
 * Record every request that reaches MSW from now until the end of the test,
 * to assert what was (or wasn't) sent. Assert bodies inside the handler.
 */
export function recordRequests(): RecordedRequest[] {
  const requests: RecordedRequest[] = []
  const listener = ({ request }: { request: Request }) => {
    requests.push({
      method: request.method,
      path: new URL(request.url).pathname.replace(/^\/api(?=\/)/, ''),
      headers: request.headers,
    })
  }
  server.events.on('request:start', listener)
  recorders.push(() => server.events.removeListener('request:start', listener))
  return requests
}

const recorders: Array<() => void> = []

/** Called by setup.ts after each test. */
export function stopRecording() {
  for (const stop of recorders.splice(0)) stop()
}
