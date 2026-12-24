import { create } from 'zustand'
import i18n, { UI_LANGUAGES } from '@/shared/i18n'
import * as authApi from '@/shared/api/auth'
import type { AuthUser, LoginResult } from '@/shared/api/auth'
import { applyTheme } from '@/shared/lib/theme'
import { useWorkspaceStore } from './workspace'

interface AuthState {
  user: AuthUser | null
  loading: boolean
  initializing: boolean
  error: string | null
  /** Backend `code` of the last login error (e.g. `invalid_credentials`). */
  errorCode: string | null
  login: (email: string, password: string, remember?: boolean) => Promise<LoginResult>
  finalizeLogin: (user: AuthUser) => Promise<void>
  logout: () => Promise<void>
  fetchUser: () => Promise<void>
  setUser: (user: AuthUser) => void
  clearError: () => void
}

function applyUserLocale(user: AuthUser) {
  if (user.ui_locale) {
    void i18n.changeLanguage(user.ui_locale)
    localStorage.setItem('ui_locale', user.ui_locale)
  } else if (!user.is_hijacked) {
    rememberDetectedLocale(user)
  }
}

/** First login without a saved language: save the one the app is showing
 *  (browser or login-page choice), so emails sent outside this browser
 *  (admin notices, the old-address notice) use it too. Never while
 *  impersonating: it would save the staff member's language on the user.
 *  Best effort: a failure only means trying again next login. */
function rememberDetectedLocale(user: AuthUser) {
  const lang = UI_LANGUAGES.some((l) => l.code === i18n.language) ? i18n.language : 'en'
  authApi.updateUiLocale(lang).then(
    () => {
      const current = useAuthStore.getState().user
      if (current?.id === user.id) useAuthStore.setState({ user: { ...current, ui_locale: lang } })
    },
    () => {},
  )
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
  errorCode: null,

  login: async (email, password, remember = false) => {
    set({ error: null, errorCode: null, loading: true })
    try {
      const result = await authApi.login({ email, password, remember })
      // 2FA branches return a partial response — the caller decides what to
      // do (OTP step or forced setup). Only set the user when login is
      // actually complete (full AuthUser shape with `id` field).
      if (authApi.isOtpChallenge(result) || authApi.isForcedSetup(result)) {
        set({ loading: false })
        return result
      }
      set({ user: result, loading: false })
      applyUserLocale(result)
      applyUserTheme(result)
      await bootstrapWorkspaces(result)
      return result
    } catch (err: unknown) {
      const error = err as { detail?: string; body?: { code?: unknown } }
      const code = typeof error.body?.code === 'string' ? error.body.code : null
      set({ error: error.detail || i18n.t('auth.login.error'), errorCode: code, loading: false })
      throw err
    }
  },

  finalizeLogin: async (user) => {
    // Used by the OTP step and the forced-setup-then-login flow to seal
    // the login once the second factor (or setup) is done. Mirrors what
    // login() does on the success branch.
    set({ user, loading: false })
    applyUserLocale(user)
    applyUserTheme(user)
    await bootstrapWorkspaces(user)
  },

  logout: async () => {
    await authApi.logout()
    set({ user: null })
    localStorage.removeItem('ui_locale')
    useWorkspaceStore.setState({ workspaces: [], activeId: null, fetched: false })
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

  clearError: () => set({ error: null, errorCode: null }),
}))
