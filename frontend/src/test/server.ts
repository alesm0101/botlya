import { http, HttpResponse } from 'msw'
import { setupServer } from 'msw/node'

/**
 * MSW server for the test suite: the network boundary is the only thing
 * mocked, so `apiFetch`, the `lib/*` clients and the stores run for real.
 * Default handlers answer requests every test needs; tests add their own
 * with `server.use(...)` (reset after each test).
 */
export const server = setupServer(
  http.get('/api/auth/csrf/', () => HttpResponse.json({ csrfToken: 'test-csrf-token' })),
)

// A request no handler matches is rejected by MSW (`onUnhandledFrame:
// 'error'` in setup.ts), but app code that catches errors (stores, toasts)
// would swallow that. Collect them here and fail the test in `afterEach`.
const unhandled: string[] = []
server.events.on('request:unhandled', ({ request }) => {
  unhandled.push(`${request.method} ${new URL(request.url).pathname}`)
})

/** Returns and clears the requests no handler matched (setup.ts). */
export function takeUnhandledRequests(): string[] {
  return unhandled.splice(0)
}

/** A request the code under test sent, as seen at the network boundary. */
export interface RecordedRequest {
  method: string
  /** Path without the `/api` prefix, e.g. `/workspaces/w1/activate/`. */
  path: string
  headers: Headers
}

const recorders: Array<() => void> = []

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

/** Called by setup.ts after each test. */
export function stopRecording() {
  for (const stop of recorders.splice(0)) stop()
}
