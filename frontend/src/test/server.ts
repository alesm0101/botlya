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
// would swallow that. Collect them here and fail the test in setup.ts.
const unhandled: string[] = []
const inFlight = new Set<string>()
server.events.on('request:unhandled', ({ request, requestId }) => {
  inFlight.delete(requestId) // MSW emits no request:end for these
  unhandled.push(`${request.method} ${new URL(request.url).pathname}`)
})

/** Returns and clears the requests no handler matched (setup.ts). */
export function takeUnhandledRequests(): string[] {
  return unhandled.splice(0)
}

// Requests MSW is still answering. A test can end while one is in flight
// (an effect's fetch, fire-and-forget code); setup.ts waits for them so the
// request is judged against that test's handlers and blamed on that test.
server.events.on('request:start', ({ requestId }) => inFlight.add(requestId))
server.events.on('request:end', ({ requestId }) => inFlight.delete(requestId))

/**
 * Resolves once no request has been in flight for a few consecutive ticks
 * (a response can trigger a follow-up request, e.g. CSRF token then POST).
 * Throws if the network does not settle within `timeoutMs`.
 */
export async function waitForNetworkIdle(timeoutMs = 2000): Promise<void> {
  const deadline = Date.now() + timeoutMs
  let idleTicks = 0
  while (idleTicks < 3) {
    if (Date.now() > deadline) {
      inFlight.clear()
      throw new Error('Requests still in flight after the test ended')
    }
    await new Promise((resolve) => setTimeout(resolve, 5))
    idleTicks = inFlight.size === 0 ? idleTicks + 1 : 0
  }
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
