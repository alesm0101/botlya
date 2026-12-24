import { create } from 'zustand'
import * as workspacesApi from '@/shared/api/workspaces'
import { isActivateRequires2FASetup, type Workspace } from '@/shared/api/workspaces'
import { isPlatformStaff } from '@/shared/lib/permissions'
import { useAuthStore } from './auth'

export type { Workspace }

/** Domain error thrown by `switchTenant` / `switchWorkspace` when the
 *  precondition for switching can't be satisfied locally. Carries a
 *  short machine-readable code so callers can branch and pick the
 *  right toast. Extends `Error` so stack traces and `instanceof`
 *  checks work in DevTools / Sentry. */
export class WorkspaceSwitchError extends Error {
  code: 'no_workspace_in_tenant' | 'workspaces_loading'
  constructor(code: 'no_workspace_in_tenant' | 'workspaces_loading') {
    super(code)
    this.name = 'WorkspaceSwitchError'
    this.code = code
  }
}

/** Result returned by the switch helpers. `'ok'` means the active
 *  workspace was actually updated; `{ requires_2fa_setup }` is the
 *  forced-enrollment branch that the caller must drive into the
 *  Setup2FAModal flow before retrying. */
export type SwitchResult =
  | { kind: 'ok' }
  | { kind: 'requires_2fa_setup'; setup_token?: string }

/** Pending forced-enrollment payload — populated when any switch
 *  endpoint returns HTTP 202 `{requires_2fa_setup}`. The Header owns
 *  the matching `<Setup2FAModal>` and re-attempts the switch on
 *  completion; producers (Header's own switchers, WorkspaceRail,
 *  CreateWorkspaceDialog) all funnel through `setPendingSetup` so
 *  the modal renders in exactly one place. */
export interface PendingSetup {
  setupToken?: string
  targetWorkspaceId: string
  targetName: string
}

interface WorkspaceState {
  workspaces: Workspace[]
  activeId: string | null
  loading: boolean
  /** True once the first `fetchWorkspaces` call has settled (success or
   *  error). Lets the UI tell "still bootstrapping" apart from "the user
   *  has no reachable workspace". */
  fetched: boolean
  error: string | null
  /** The automatic activation of a regular user's first workspace failed:
   *  nothing is selected (no local-only selection) and the layout offers a
   *  retry. Cleared by the next successful switch / fetch. */
  activationFailed: boolean
  pendingSetup: PendingSetup | null
  fetchWorkspaces: () => Promise<void>
  /** Refetch a single workspace and upsert it into the store, leaving the
   *  rest of the list untouched. Cheaper than fetchWorkspaces when only the
   *  active workspace's data (e.g. locales_with_content) needs refreshing. */
  refreshWorkspace: (id: string) => Promise<void>
  setActiveId: (id: string | null) => void
  setPendingSetup: (setup: PendingSetup | null) => void
  /** Switch the active workspace. Resolves with `{ kind: 'ok' }` when
   *  the activation completes, or `{ kind: 'requires_2fa_setup', ... }`
   *  when the target tenant enforces 2FA and the user hasn't enrolled —
   *  the auth store is NOT touched on the 2FA branch so the SPA stays
   *  in the previous tenant until enrollment finishes. */
  switchWorkspace: (id: string) => Promise<SwitchResult>
  /** Switch to the first available workspace of `tenantId`. Throws
   *  `WorkspaceSwitchError('no_workspace_in_tenant')` when the user
   *  has no reachable workspace there, or
   *  `WorkspaceSwitchError('workspaces_loading')` when the workspace
   *  store hasn't finished loading yet. Otherwise delegates to
   *  `switchWorkspace` and surfaces the same SwitchResult.
   *  Tenant membership is what the user picks; `active_workspace` is
   *  what the backend uses as the tenant anchor, so the switcher
   *  hops via a workspace activation. */
  switchTenant: (tenantId: string) => Promise<SwitchResult>
}

let autoActivating = false

export const useWorkspaceStore = create<WorkspaceState>((set, get) => ({
  workspaces: [],
  activeId: null,
  loading: false,
  fetched: false,
  error: null,
  activationFailed: false,
  pendingSetup: null,
  setPendingSetup: (setup) => set({ pendingSetup: setup }),

  fetchWorkspaces: async () => {
    set({ loading: true, error: null })
    try {
      const list = await workspacesApi.listWorkspaces()
      // A selection that's no longer in the list (deactivated, trashed…)
      // is no selection: fall through to auto-activation / the picker.
      const current = get().activeId
      const stillThere = current != null && list.some((w) => w.id === current)
      set({ workspaces: list, loading: false, fetched: true, ...(stillThere ? {} : { activeId: null }) })
      // No active workspace on the server yet. Regular users land in the
      // first one — activated server-side, so `request.workspace` (lists,
      // creates) matches what the SPA shows. Platform staff get no default:
      // they see every tenant's workspaces and pick a tenant first
      // (StaffPickTenant), instead of an arbitrary "Default".
      if (
        get().activeId == null && list.length > 0 && !autoActivating
        && get().pendingSetup == null && !isPlatformStaff(useAuthStore.getState().user)
      ) {
        const target = list[0]
        // One auto-activation at a time (StrictMode / repeated fetches).
        autoActivating = true
        try {
          const result = await get().switchWorkspace(target.id)
          if (result.kind === 'requires_2fa_setup') {
            get().setPendingSetup({ setupToken: result.setup_token, targetWorkspaceId: target.id, targetName: target.name })
          }
        } catch {
          // Activation failed (network, inactive tenant…): don't pretend a
          // workspace is active that the server doesn't know about — leave
          // it unselected and let the layout offer a retry.
          set({ activationFailed: true })
        } finally {
          autoActivating = false
        }
      }
    } catch (err: unknown) {
      const apiError = err as { detail?: string }
      set({ loading: false, fetched: true, error: apiError.detail ?? 'Could not load workspaces' })
    }
  },

  refreshWorkspace: async (id) => {
    try {
      const fresh = await workspacesApi.getWorkspace(id)
      set((state) => ({
        workspaces: state.workspaces.map((w) => (w.id === id ? fresh : w)),
      }))
    } catch {
      // Best-effort refresh; leave the cached workspace in place on failure.
    }
  },

  setActiveId: (id) => set({ activeId: id }),

  switchWorkspace: async (id) => {
    set({ loading: true, error: null })
    try {
      const res = await workspacesApi.activateWorkspace(id)
      // The backend may return 202 instead of 200 when the target
      // tenant requires 2FA and the user has no confirmed TOTP device.
      // The activation is NOT applied server-side in that case; we
      // must NOT touch the auth store, and we surface the challenge
      // to the caller so it can drive the Setup2FAModal flow.
      if (isActivateRequires2FASetup(res)) {
        set({ loading: false })
        return { kind: 'requires_2fa_setup', setup_token: res.setup_token ?? undefined }
      }
      // Propagate refreshed user (role + workspace_* fields) to auth store.
      useAuthStore.getState().setUser(res.user)
      set({ activeId: id, loading: false, activationFailed: false })
      return { kind: 'ok' }
    } catch (err: unknown) {
      const apiError = err as { detail?: string }
      set({ loading: false, error: apiError.detail ?? 'Could not switch workspace' })
      throw err
    }
  },

  switchTenant: async (tenantId) => {
    // Guard against a race between auth bootstrap (which already shows
    // user.tenants[]) and the workspaces fetch — without this, clicking
    // the switcher mid-bootstrap would throw `no_workspace_in_tenant`
    // for what is actually a transient state.
    const state = get()
    if (state.loading || state.workspaces.length === 0) {
      throw new WorkspaceSwitchError('workspaces_loading')
    }
    // Find the first workspace of the target tenant. The store holds
    // every workspace the user has access to across all tenants (the
    // backend `/workspaces/` list is membership-driven and not filtered
    // by active tenant).
    const target = state.workspaces.find((w) => w.tenant === tenantId)
    if (target == null) {
      // The auth store says the user belongs to the tenant but they
      // have no workspace there yet. Tenant-owner without explicit
      // workspace membership is still resolved server-side via the
      // owner bypass, so this is rare (workspace creation in flight).
      // Throw so the caller doesn't show a "Switched to X" toast for
      // a silent no-op.
      throw new WorkspaceSwitchError('no_workspace_in_tenant')
    }
    return get().switchWorkspace(target.id)
  },
}))

/** Hook returning the currently active workspace object (or null if not loaded).
 *  Single selector to avoid the double subscription that two
 *  `useWorkspaceStore` calls would induce. */
export function useActiveWorkspace(): Workspace | null {
  return useWorkspaceStore((s) => {
    if (s.activeId == null) return null
    return s.workspaces.find((w) => w.id === s.activeId) ?? null
  })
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
