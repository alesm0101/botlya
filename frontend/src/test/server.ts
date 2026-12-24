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

// Real timers, captured before any test can install fake ones
// (vi.useFakeTimers in a test or a beforeAll): the waits below must keep
// running on real time.
const realSetTimeout = globalThis.setTimeout
const realNow = Date.now

/** Resolves after `ms` of real time, even while fake timers are installed. */
export function realSleep(ms = 0): Promise<void> {
  return new Promise((resolve) => realSetTimeout(resolve, ms))
}

/** `/auth/me/` with no session, as the backend answers an anonymous visitor. */
export const noSession = http.get('/api/auth/me/', () =>
  HttpResponse.json({ detail: 'Not authenticated.' }, { status: 401 }))

/**
 * Answers `method path` with `reply(body)` and collects the JSON bodies it
 * received, in order: `expect(bodies).toEqual([...])` checks what was sent.
 * JSON bodies only (an empty or non-JSON body makes the handler throw). A
 * body is recorded once it has been read, so to prove nothing was sent use
 * `recordRequests()` after the app has settled, not `bodies` mid-flow.
 */
export function captureJson<B = unknown>(
  method: 'post' | 'patch' | 'put',
  path: string,
  reply: (body: B) => Response,
): B[] {
  const bodies: B[] = []
  server.use(http[method](path, async ({ request }) => {
    const body = (await request.json()) as B
    bodies.push(body)
    return reply(body)
  }))
  return bodies
}

const label = (request: Request) => `${request.method} ${new URL(request.url).pathname}`

// Problems seen at the network boundary, reported (and cleared) by setup.ts
// after each test:
// - a request no handler matched: MSW rejects it (`onUnhandledFrame: 'error'`),
//   but app code that catches errors (stores, toasts) would swallow that;
// - a handler that threw: MSW only logs it and the request errors out.
const problems: string[] = []
/** requestId → "METHOD /path" of requests MSW is still answering (see below). */
const inFlight = new Map<string, string>()
server.events.on('request:unhandled', ({ request, requestId }) => {
  // With the 'error' strategy MSW errors the request without request:end.
  inFlight.delete(requestId)
  problems.push(`no MSW handler for ${label(request)}`)
})
server.events.on('unhandledException', ({ request, requestId, error }) => {
  inFlight.delete(requestId) // MSW emits no request:end on this path
  problems.push(`handler for ${label(request)} threw: ${error.message}`)
})

/** Returns and clears the network problems seen so far (setup.ts). */
export function takeNetworkProblems(): string[] {
  return problems.splice(0)
}

// Requests MSW is still answering. A test can end while one is in flight (an
// effect's or unmount's fetch, fire-and-forget code); setup.ts waits for them
// so the request is judged against that test's handlers and blamed on it.
server.events.on('request:start', ({ request, requestId }) => {
  inFlight.set(requestId, label(request))
  // MSW emits no request:end for a request the app aborts. Known limit: if
  // that request's handler throws later, it is reported in the next test.
  request.signal.addEventListener('abort', () => inFlight.delete(requestId), { once: true })
})
server.events.on('request:end', ({ requestId }) => inFlight.delete(requestId))

/** True when no request is in flight (cheap check before waiting). */
export function isNetworkQuiet(): boolean {
  return inFlight.size === 0
}

/**
 * Resolves once no request has been in flight for a few consecutive ticks
 * (a response can trigger a follow-up request, e.g. CSRF token then POST).
 * Throws, naming the requests, if the network does not settle in `timeoutMs`
 * (e.g. a handler with `delay('infinite')`, or polling). Uses real time even
 * while fake timers are installed.
 */
export async function waitForNetworkIdle(timeoutMs = 2000): Promise<void> {
  const deadline = realNow() + timeoutMs
  let idleTicks = 0
  while (idleTicks < 3) {
    if (realNow() > deadline) {
      const pending = [...new Set(inFlight.values())]
      inFlight.clear()
      throw new Error(`Requests still in flight after the test ended: ${pending.join(', ')}`)
    }
    await realSleep(5)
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
