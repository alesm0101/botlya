import { create } from 'zustand'
import * as workspacesApi from '@/lib/workspaces'
import type { Workspace } from '@/lib/workspaces'
import { useAuthStore } from './auth'

export type { Workspace }

interface WorkspaceState {
  workspaces: Workspace[]
  activeId: string | null
  loading: boolean
  error: string | null
  fetchWorkspaces: () => Promise<void>
  setActiveId: (id: string | null) => void
  switchWorkspace: (id: string) => Promise<void>
}

export const useWorkspaceStore = create<WorkspaceState>((set, get) => ({
  workspaces: [],
  activeId: null,
  loading: false,
  error: null,

  fetchWorkspaces: async () => {
    set({ loading: true, error: null })
    try {
      const list = await workspacesApi.listWorkspaces()
      set({ workspaces: list, loading: false })
      // If no active workspace yet, default to first.
      if (get().activeId == null && list.length > 0) {
        set({ activeId: list[0].id })
      }
    } catch (err: unknown) {
      const apiError = err as { detail?: string }
      set({ loading: false, error: apiError.detail ?? 'Could not load workspaces' })
    }
  },

  setActiveId: (id) => set({ activeId: id }),

  switchWorkspace: async (id) => {
    set({ loading: true, error: null })
    try {
      const { user } = await workspacesApi.activateWorkspace(id)
      // Propagate refreshed user (role + workspace_* fields) to auth store.
      useAuthStore.getState().setUser(user)
      set({ activeId: id, loading: false })
    } catch (err: unknown) {
      const apiError = err as { detail?: string }
      set({ loading: false, error: apiError.detail ?? 'Could not switch workspace' })
      throw err
    }
  },
}))

/** Hook returning the currently active workspace object (or null if not loaded). */
export function useActiveWorkspace(): Workspace | null {
  const workspaces = useWorkspaceStore((s) => s.workspaces)
  const activeId = useWorkspaceStore((s) => s.activeId)
  if (activeId == null) return null
  return workspaces.find((w) => w.id === activeId) ?? null
}
