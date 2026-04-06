import { create } from 'zustand'
import { apiFetch } from '@/lib/api'

interface User {
  id: number
  username: string
  email: string
  first_name: string
  last_name: string
  role: string
  tenant_id: number | null
}

interface AuthState {
  user: User | null
  loading: boolean
  initializing: boolean
  error: string | null
  login: (email: string, password: string) => Promise<void>
  register: (data: { email: string; password: string; first_name: string; last_name: string }) => Promise<void>
  logout: () => Promise<void>
  fetchUser: () => Promise<void>
  clearError: () => void
}

export const useAuthStore = create<AuthState>((set) => ({
  user: null,
  loading: false,
  initializing: true,
  error: null,

  login: async (email, password) => {
    set({ error: null, loading: true })
    try {
      const user = await apiFetch<User>('/auth/login/', {
        method: 'POST',
        body: JSON.stringify({ email, password }),
      })
      set({ user, loading: false })
    } catch (err: unknown) {
      const error = err as { detail?: string }
      set({ error: error.detail || 'Login failed', loading: false })
      throw err
    }
  },

  register: async (data) => {
    set({ error: null, loading: true })
    try {
      const user = await apiFetch<User>('/auth/register/', {
        method: 'POST',
        body: JSON.stringify(data),
      })
      set({ user, loading: false })
    } catch (err: unknown) {
      const error = err as { detail?: string }
      set({ error: error.detail || 'Registration failed', loading: false })
      throw err
    }
  },

  logout: async () => {
    await apiFetch('/auth/logout/', { method: 'POST' })
    set({ user: null })
  },

  fetchUser: async () => {
    set({ initializing: true })
    try {
      const user = await apiFetch<User>('/auth/me/')
      set({ user, initializing: false })
    } catch {
      set({ user: null, initializing: false })
    }
  },

  clearError: () => set({ error: null }),
}))
