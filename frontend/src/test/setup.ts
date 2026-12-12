import '@testing-library/jest-dom/vitest'
import { afterEach, beforeAll, vi } from 'vitest'
import { cleanup } from '@testing-library/react'
import { toast } from 'sonner'
import i18n from '@/i18n'
import { useAuthStore } from '@/stores/auth'
import { useWorkspaceStore } from '@/stores/workspace'

// Snapshot the pristine store states so every test starts from scratch.
const initialAuth = useAuthStore.getState()
const initialWorkspace = useWorkspaceStore.getState()

beforeAll(async () => {
  // Assertions build their expected text with `i18n.t`, so the language only
  // has to be deterministic, not a particular one.
  await i18n.changeLanguage('en')
})

afterEach(() => {
  cleanup()
  toast.dismiss()
  vi.unstubAllGlobals()
  vi.restoreAllMocks()
  localStorage.clear()
  useAuthStore.setState(initialAuth, true)
  useWorkspaceStore.setState(initialWorkspace, true)
})
