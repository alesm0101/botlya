import '@testing-library/jest-dom/vitest'
import { afterAll, afterEach, beforeAll, vi } from 'vitest'
import { cleanup } from '@testing-library/react'
import i18n from '@/i18n'
import { useAuthStore } from '@/stores/auth'
import { useWorkspaceStore } from '@/stores/workspace'
import { server, stopRecording, takeUnhandledRequests, waitForNetworkIdle } from './server'

// Snapshot the pristine store states so every test starts from scratch.
const initialAuth = useAuthStore.getState()
const initialWorkspace = useWorkspaceStore.getState()

// Assertions build their expected text with `i18n.t`. A key missing from the
// catalog would make `i18n.t(key)` return the key itself on both sides and
// pass, so a missing key fails the test instead.
const missingKeys: string[] = []
i18n.options.saveMissing = true
i18n.options.missingKeyHandler = (_lngs, _ns, key) => {
  missingKeys.push(key)
}

function failOn(problem: string, items: string[]) {
  if (items.length > 0) throw new Error(`${problem}: ${items.join(', ')}`)
}

/** Waits for in-flight requests, then fails on unhandled requests / missing keys. */
async function checkNetworkAndKeys() {
  try {
    await waitForNetworkIdle()
  } finally {
    failOn('Requests without an MSW handler', takeUnhandledRequests())
    failOn('Missing i18n keys', missingKeys.splice(0))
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
    // Before any reset, so a late request still sees this test's handlers.
    await checkNetworkAndKeys()
  } finally {
    cleanup()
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

afterAll(async () => {
  try {
    await checkNetworkAndKeys()
  } finally {
    server.close()
  }
})
