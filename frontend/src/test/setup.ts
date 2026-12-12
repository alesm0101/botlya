import '@testing-library/jest-dom/vitest'
import { afterAll, afterEach, beforeAll, vi } from 'vitest'
import { cleanup } from '@testing-library/react'
import i18n from '@/i18n'
import { useAuthStore } from '@/stores/auth'
import { useWorkspaceStore } from '@/stores/workspace'
import { server, stopRecording, takeNetworkProblems, waitForNetworkIdle } from './server'

// Snapshot the pristine store states so every test starts from scratch.
const initialAuth = useAuthStore.getState()
const initialWorkspace = useWorkspaceStore.getState()

// Assertions build their expected text with `i18n.t`. A key missing from the
// catalog would make `i18n.t(key)` return the key itself on both sides and
// pass, so a missing key fails the test instead. Same for a key that points
// to a group of keys (an object), not a string. Keys missing only in `es`
// are not caught: tests run in `en`, the fallback language.
const badKeys = new Set<string>()
i18n.options.saveMissing = true
i18n.options.missingKeyHandler = (_lngs, _ns, key) => {
  badKeys.add(key)
}
i18n.options.returnedObjectHandler = (key) => {
  badKeys.add(`${key} (not a string)`)
  return key
}

function failOn(problem: string, items: string[]) {
  if (items.length > 0) throw new Error(`${problem}: ${items.join('; ')}`)
}

/** Waits for in-flight requests, then fails on network problems / bad keys. */
async function checkNetworkAndKeys() {
  try {
    await waitForNetworkIdle()
  } finally {
    failOn('Network', takeNetworkProblems())
    const keys = [...badKeys]
    badKeys.clear()
    failOn('Missing i18n keys', keys)
  }
}

// The language only has to be deterministic, not a particular one. Reset
// after each test too: login/fetchUser switch it to the user's `ui_locale`.
beforeAll(async () => {
  server.listen({ onUnhandledFrame: 'error' })
  await i18n.changeLanguage('en')
})

afterEach(async () => {
  try {
    // A test may leave fake timers on; the network wait needs real ones.
    vi.useRealTimers()
    // Unmount first: unmount effects may still send requests. Then wait for
    // the network before resetting handlers, so every request of this test
    // is judged against this test's handlers and fails this test.
    cleanup()
    await checkNetworkAndKeys()
  } finally {
    server.resetHandlers()
    stopRecording()
    vi.unstubAllGlobals()
    vi.restoreAllMocks()
    localStorage.clear()
    document.documentElement.classList.remove('dark') // applyTheme
    useAuthStore.setState(initialAuth, true)
    useWorkspaceStore.setState(initialWorkspace, true)
    await i18n.changeLanguage('en')
  }
})

// Catches what happens after the last afterEach (e.g. a file's own afterAll).
afterAll(async () => {
  try {
    await checkNetworkAndKeys()
  } finally {
    server.close()
  }
})
