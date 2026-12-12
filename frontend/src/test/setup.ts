import '@testing-library/jest-dom/vitest'
import { afterAll, afterEach, beforeAll, beforeEach, vi } from 'vitest'
import { cleanup } from '@testing-library/react'
import i18n from '@/i18n'
import { useAuthStore } from '@/stores/auth'
import { useWorkspaceStore } from '@/stores/workspace'
import { isNetworkQuiet, server, stopRecording, takeNetworkProblems, waitForNetworkIdle } from './server'

// Snapshot the pristine store states so every test starts from scratch.
const initialAuth = useAuthStore.getState()
const initialWorkspace = useWorkspaceStore.getState()

// Assertions build their expected text with `i18n.t`. A key missing from the
// catalog would make `i18n.t(key)` return the key itself on both sides and
// pass, so a missing key fails the test instead. Same for a key that points
// to a group of keys (an object), not a string. Not reported: calls with an
// explicit `defaultValue` (the app uses that on purpose for backend values,
// e.g. `t(\`audit.action.${a}\`, { defaultValue: a })`), and keys missing
// only in `es` (tests run in `en`, the fallback language).
const badKeys = new Set<string>()
i18n.options.saveMissing = true
i18n.options.missingKeyHandler = (_lngs, _ns, key, _fallback, _update, options) => {
  // defaultValue, or plural defaults such as defaultValue_one / _other.
  if (Object.keys((options as object | undefined) ?? {}).some((k) => k.startsWith('defaultValue'))) return
  badKeys.add(key)
}
i18n.options.returnedObjectHandler = (key) => {
  badKeys.add(`${key} (not a string)`)
  return key
}

function errorMessage(err: unknown): string {
  return err instanceof Error ? err.message : String(err)
}

/**
 * Collects (and clears) everything wrong at the end of a test: a step that
 * threw, requests still in flight, unhandled requests or throwing handlers,
 * bad i18n keys. Never throws itself, so nothing is left over for the next
 * test and no problem hides another.
 */
async function collectProblems(steps: Array<() => unknown>): Promise<string[]> {
  const found: string[] = []
  for (const step of steps) {
    try {
      await step()
    } catch (err) {
      found.push(errorMessage(err))
    }
  }
  found.push(...takeNetworkProblems().map((p) => `Network: ${p}`))
  if (badKeys.size > 0) found.push(`Missing i18n keys: ${[...badKeys].join(', ')}`)
  badKeys.clear()
  return found
}

function failOn(when: string, problems: string[]) {
  if (problems.length > 0) throw new Error(`${when}:\n- ${problems.join('\n- ')}`)
}

// The language only has to be deterministic, not a particular one. Reset
// after each test too: login/fetchUser switch it to the user's `ui_locale`.
beforeAll(async () => {
  server.listen({ onUnhandledFrame: 'error' })
  await i18n.changeLanguage('en')
  // `i18n.t` calls while the test file was loading (module level, describe).
  failOn('While loading the test file', await collectProblems([]))
})

// Problems left between tests (by a file's or describe's beforeAll/afterAll
// hooks, or by a late request of the previous test) are reported before the
// next test runs (this runs before the file's own beforeEach). Only waits
// for the network when something is in flight, to keep tests fast.
beforeEach(async () => {
  // One macrotask first: MSW only sees a just-sent request (request:start)
  // on a later tick, e.g. an un-awaited fetch in a beforeAll.
  await new Promise((resolve) => setTimeout(resolve, 0))
  const steps = isNetworkQuiet() ? [] : [() => waitForNetworkIdle()]
  failOn('Before the test (left by a beforeAll/afterAll hook or the previous test)', await collectProblems(steps))
})

afterEach(async () => {
  const problems = await collectProblems([
    // A test may leave fake timers on; the network wait needs real ones.
    () => vi.useRealTimers(),
    // Unmount first: unmount effects may still send requests.
    () => cleanup(),
    // Before resetting handlers, so every request of this test is judged
    // against this test's handlers and fails this test.
    () => waitForNetworkIdle(),
  ])
  try {
    server.resetHandlers()
    stopRecording()
    vi.unstubAllGlobals()
    vi.restoreAllMocks()
    localStorage.clear()
    document.documentElement.classList.remove('dark') // applyTheme
    useAuthStore.setState(initialAuth, true)
    useWorkspaceStore.setState(initialWorkspace, true)
    await i18n.changeLanguage('en')
  } finally {
    failOn('After the test', problems)
  }
})

// Catches what happens after the last afterEach (e.g. a file's own afterAll).
afterAll(async () => {
  try {
    failOn('After all tests', await collectProblems([() => waitForNetworkIdle()]))
  } finally {
    server.close()
  }
})
