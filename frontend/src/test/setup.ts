import '@testing-library/jest-dom/vitest'
import { afterAll, afterEach, beforeAll, vi } from 'vitest'
import { cleanup } from '@testing-library/react'
import i18n from '@/i18n'
import { useAuthStore } from '@/stores/auth'
import { useWorkspaceStore } from '@/stores/workspace'
import { server, stopRecording, takeUnhandledRequests } from './server'

// Snapshot the pristine store states so every test starts from scratch.
const initialAuth = useAuthStore.getState()
const initialWorkspace = useWorkspaceStore.getState()

// Assertions build their expected text with `i18n.t`, so the language only
// has to be deterministic, not a particular one. Reset after each test too:
// login/fetchUser switch it to the user's `ui_locale`.
beforeAll(async () => {
  server.listen({ onUnhandledFrame: 'error' })
  await i18n.changeLanguage('en')
})

afterEach(async () => {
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

  const unhandled = takeUnhandledRequests()
  if (unhandled.length > 0) {
    throw new Error(`Requests without an MSW handler: ${unhandled.join(', ')}`)
  }
})

afterAll(() => server.close())
