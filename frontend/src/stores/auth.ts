import { create } from 'zustand'
import i18n from '@/i18n'
import * as authApi from '@/lib/auth'
import type { AuthUser } from '@/lib/auth'
import { applyTheme } from '@/lib/theme'
import { useWorkspaceStore } from './workspace'

interface AuthState {
  user: AuthUser | null
  loading: boolean
  initializing: boolean
  error: string | null
  login: (email: string, password: string, remember?: boolean) => Promise<void>
  logout: () => Promise<void>
  fetchUser: () => Promise<void>
  setUser: (user: AuthUser) => void
  clearError: () => void
}

function applyUserLocale(user: AuthUser) {
  if (user.ui_locale) {
    i18n.changeLanguage(user.ui_locale)
    localStorage.setItem('ui_locale', user.ui_locale)
  }
}

function applyUserTheme(user: AuthUser) {
  // Server is the source of truth on login. Overwrites the localStorage cache
  // that was applied synchronously at app boot in main.tsx.
  if (user.theme) applyTheme(user.theme)
}

async function bootstrapWorkspaces(user: AuthUser) {
  const { fetchWorkspaces, setActiveId } = useWorkspaceStore.getState()
  if (user.active_workspace_id) setActiveId(user.active_workspace_id)
  await fetchWorkspaces()
}

export const useAuthStore = create<AuthState>((set) => ({
  user: null,
  loading: false,
  initializing: true,
  error: null,

  login: async (email, password, remember = false) => {
    set({ error: null, loading: true })
    try {
      const user = await authApi.login({ email, password, remember })
      set({ user, loading: false })
      applyUserLocale(user)
      applyUserTheme(user)
      await bootstrapWorkspaces(user)
    } catch (err: unknown) {
      const error = err as { detail?: string }
      set({ error: error.detail || 'Login failed', loading: false })
      throw err
    }
  },

  logout: async () => {
    await authApi.logout()
    set({ user: null })
    localStorage.removeItem('ui_locale')
    useWorkspaceStore.setState({ workspaces: [], activeId: null })
  },

  fetchUser: async () => {
    set({ initializing: true })
    try {
      const user = await authApi.fetchMe()
      set({ user, initializing: false })
      applyUserLocale(user)
      applyUserTheme(user)
      await bootstrapWorkspaces(user)
    } catch {
      set({ user: null, initializing: false })
    }
  },

  setUser: (user) => set({ user }),

  clearError: () => set({ error: null }),
}))
