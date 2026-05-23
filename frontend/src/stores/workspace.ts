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
  /** Switch to the first available workspace of `tenantId`. Throws
   *  `{ detail: 'no_workspace_in_tenant' }` when the user has no
   *  reachable workspace there — callers gate their success UI on the
   *  resolved promise so a silent no-op doesn't surface as a false
   *  "Switched to X" toast. Used by the desktop / mobile tenant switcher:
   *  tenant membership is what the user picks, but `active_workspace`
   *  is what the backend uses as the tenant anchor, so the switcher
   *  hops via a workspace activation. */
  switchTenant: (tenantId: string) => Promise<void>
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

  switchTenant: async (tenantId) => {
    // Find the first workspace of the target tenant. The store already
    // holds every workspace the user has access to across all tenants
    // (the backend `/workspaces/` list is membership-driven and not
    // filtered by active tenant).
    const target = get().workspaces.find((w) => w.tenant === tenantId)
    if (target == null) {
      // The auth store says the user belongs to the tenant but they have
      // no workspace there yet (owner without explicit membership is
      // still resolved server-side via the tenant-owner bypass, so this
      // is a rare race during workspace creation). Throw so the caller
      // doesn't display a "Switched to X" success toast for a no-op.
      throw { detail: 'no_workspace_in_tenant' } as { detail: string }
    }
    await get().switchWorkspace(target.id)
  },
}))

/** Hook returning the currently active workspace object (or null if not loaded). */
export function useActiveWorkspace(): Workspace | null {
  const workspaces = useWorkspaceStore((s) => s.workspaces)
  const activeId = useWorkspaceStore((s) => s.activeId)
  if (activeId == null) return null
  return workspaces.find((w) => w.id === activeId) ?? null
}

/** Hook returning the tenant id of the currently active workspace.
 *  Null when no workspace is active (anonymous, mid-login, or fresh staff).
 *  Implemented as a single selector to avoid the double subscription
 *  that calling `useActiveWorkspace()` here would induce. */
export function useActiveTenantId(): string | null {
  return useWorkspaceStore((s) => {
    if (s.activeId == null) return null
    return s.workspaces.find((w) => w.id === s.activeId)?.tenant ?? null
  })
}
