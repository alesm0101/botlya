# Plan: Staff (platform super admin) mode — consistent workspace/tenant context between SPA and backend

**Task ID:** 123nx3khxkr
**Branch:** 123nx3khxkr/staff-tenant-workspace-context
**Status:** IMPLEMENTED (alternative to proposal 2: keep `resolved_tenant_context`, one server-activated workspace)

## Summary

A platform staff/superuser without a `TenantMembership` sees an arbitrary
"Default" workspace that the SPA picked locally (never activated server-side),
lists that mix every tenant's content, failing creates, and no tenant switcher.
Fix it by making the SPA and the backend agree on **one active workspace**,
giving staff a real tenant switcher and a "pick a tenant" start state.

**Deviation from the ticket's proposal 2 (decision to approve):** the ticket
suggests changing `User.resolved_tenant_context()` so staff get
`request.tenant = active_workspace.tenant` everywhere. Mapping every consumer
showed that this would silently change unrelated behaviour:
- staff god-mode views would narrow to one tenant (`TenantViewSetMixin`,
  archive/trash `_scope_workspace_qs`, `TenantAdminMixin` in /admin, `?tenant=`
  ignored);
- `WorkspaceViewSet.get_queryset` would stop returning all workspaces to staff,
  so after activating one workspace staff could no longer activate another
  (switching tenants would break);
- each tenant's `require_2fa` policy would start applying to staff (login gate
  and 2FA disable), on top of `STAFF_REQUIRE_2FA`;
- staff API calls would count against the tenant's plan throttle.

Instead: keep `resolved_tenant_context()` as is, and fix the two concrete
places where staff need "the tenant of what I'm looking at", taking it from
the **active workspace** explicitly. Once the SPA activates a workspace,
`request.workspace` is set, so workspace-scoped lists are filtered and creates
work (`_resolve_workspace` already uses `request.workspace`).

## Steps

### Backend
1. **Team API for staff** — `team/views.py` `_caller_tenant_id`: when
   `request.tenant` is None and the caller is a platform account with an active
   workspace, use `request.workspace.tenant_id`. Gives staff the real roster /
   invites of the tenant they're looking at instead of `[]` /
   `no_active_tenant`. Permission checks (`can_view_platform_team`,
   `can_promote_to_tenant_owner`, step-up) are unchanged.
2. **Activation for platform accounts** — `api/viewsets.py`
   `WorkspaceViewSet.activate` / `get_queryset`: use `is_staff or is_superuser`
   consistently (today `is_staff` only).
3. **Document the decision** in `docs/ARCHITECTURE.md` (staff tenant context =
   active workspace, `request.tenant` stays membership-based).
4. **Tests** (staff without membership, two tenants A/B with a "Default"
   workspace each): activate A's workspace → pages/services lists only show A;
   create a page without `?workspace=` works and lands in A; team members list
   returns A's roster; invite create goes to A; activate B's workspace still
   works (switch); `/me` for staff with no active workspace stays empty (no
   arbitrary default); `request.tenant` / tenant 2FA policy unchanged for staff.

### Frontend
5. **One active workspace, agreed with the server** — `stores/workspace.ts`
   `fetchWorkspaces`: when the server has no active workspace, non-staff users
   get the first workspace **activated** via `switchWorkspace` (not just a local
   `setActiveId`); a 2FA-setup answer goes through `setPendingSetup` like the
   other switches. Platform accounts get **no default** (stay unselected).
6. **Staff tenant switcher** — `Header.tsx` `DesktopTenantSwitcher` (and the
   mobile switcher): for platform accounts list **every tenant** derived from
   the workspaces list (staff see all workspaces), shown whenever there's at
   least one; role label "Platform staff" when not a member, owner/member as
   today otherwise.
7. **"Tenant / Workspace" label** — header and rail show
   `Tenant name / Workspace name` for platform accounts (e.g. "Botlya / Default").
8. **"Pick a tenant" start state** — new `StaffPickTenant` component rendered by
   the dashboard layout for platform accounts with no active workspace on
   workspace-scoped routes (`/profile` stays reachable): lists tenants → picking
   one activates its first workspace (`switchTenant`).
9. **Create workspace for staff** — `CreateWorkspaceDialog`: platform accounts
   that aren't a member of the active tenant get the tenant select prefilled
   with the active tenant (today it's only shown when `tenant_id` is empty, so
   the create fails with "Pick a tenant").
10. **i18n** keys in `en.json` / `es.json` (tú).

### Docs
11. `docs/ARCHITECTURE.md` (decision above), `backend/team/llm-api.md` (staff
    roster follows the active workspace), plan status.

## Files to create/modify
- `backend/team/views.py` — `_caller_tenant_id` staff fallback.
- `backend/api/viewsets.py` — platform-account check in workspace activate / list.
- `backend/team/tests/…`, `backend/api/tests/…` — staff context tests.
- `frontend/src/stores/workspace.ts` — server-activated default, none for staff.
- `frontend/src/components/layout/Header.tsx` — staff tenant switcher, label.
- `frontend/src/components/layout/WorkspaceRail.tsx` — label / empty state hook-up.
- `frontend/src/components/layout/DashboardLayout.tsx` — render `StaffPickTenant`.
- `frontend/src/components/workspace/StaffPickTenant.tsx` — new.
- `frontend/src/components/workspace/CreateWorkspaceDialog.tsx` — tenant prefill.
- `frontend/src/lib/permissions.ts` — `isPlatformAccount(user)` helper if missing.
- `frontend/src/i18n/locales/{en,es}.json`.
- `docs/ARCHITECTURE.md`, `backend/team/llm-api.md`, this plan.

## Dependencies
- None.

## Risks / Considerations
- Non-staff users whose server-side `active_workspace` is empty now trigger an
  activation request on load (one extra call, only in that case; `/me` already
  assigns one for almost everyone).
- Staff lists with **no** active workspace keep the cross-tenant god-mode
  (unchanged); the SPA just doesn't show workspace pages until a tenant is
  picked.
- Frontend tests are out of scope (separate card), as in previous tasks.

## Implementation notes
- `WorkspaceViewSet.get_queryset` now returns every workspace to platform
  accounts even when they hold some membership (needed for the all-tenants
  switcher and for activating another tenant's workspace).
- `CreateWorkspaceDialog` always activates the new workspace (staff can
  activate any workspace), with the tenant prefilled for staff who aren't a
  member of the active tenant.
- `isPlatformStaff` (SPA) = `is_staff || is_superuser`, same rule as the backend.
- Tests: `backend/api/tests/test_staff_context.py` (7). Frontend tests out of
  scope (separate card).

## Review fixes (adversarial review of PR #70; user approved both recommendations)
- Staff with one membership acted on the wrong tenant: `_caller_tenant_id`
  and `WorkspaceViewSet.perform_create` now use the viewed tenant (active
  workspace / sent `tenant`) before the membership-based `request.tenant`.
- Decision 1: "staff" = `is_staff` everywhere in this flow (reverted the
  `is_superuser` additions in activate / list / SPA `isPlatformStaff`).
- Decision 2: `activate` keeps applying the tenant's `require_2fa` to staff;
  ARCHITECTURE documents the exception.
- Staff list hides inactive workspaces; `activate` refuses them
  (`workspace_inactive`).
- SPA: spinner instead of pages while staff workspaces load; picker gated on
  the resolved active tenant (stale ids); one auto-activation at a time and
  none while a 2FA setup is pending; create-workspace activates before the
  list reload and sends 2FA to the shared modal; shared `useSwitchTenant`;
  scrollable tenant lists; picker load error + retry; tenant prefill when
  data arrives; "Require 2FA" card only for members of the active tenant;
  archive tenant badge for staff without memberships; logo `role="img"`;
  mobile label truncation; neutral picker copy.
- Desktop "Tenant / Workspace": the tenant switcher sits right before the
  workspace label in the header, which reads as "Botlya ▾ | D Default";
  no extra label was added there.
- Tests: staff with one membership (roster, removal, create in sent /
  own tenant), regular user can't list/activate foreign workspaces,
  inactive workspaces, superuser without `is_staff`.

## Review round 2 fixes
- One helper for "the caller's tenant": `core.tenancy.viewed_tenant(request)`
  (staff: usable active workspace's tenant first, else `request.tenant`).
  Used by `_resolve_tenant` (TenantViewSetMixin, subscription), the
  workspace archive, `_caller_tenant_id` and `perform_create` (staff
  without `tenant` in the body).
- `perform_create`: malformed / unknown / inactive `tenant` → 400.
- Regular users' workspace list hides workspaces of inactive tenants.
- SPA: deactivate / delete land in another active workspace of the same
  tenant, activated server-side (staff with none → picker); create-workspace
  reports an activation failure separately and selects the new workspace
  after the list reload; failed auto-activation leaves nothing selected
  (no local-only selection); mobile switcher translated errors + scroll;
  picker loading state; `common.retry`.
- Docs: `tenants/llm-api.md` (list, create, activate responses),
  ARCHITECTURE ("viewed_tenant", label wording).

## Review round 3 fixes
- `viewed_tenant`: staff whose active workspace is no longer usable get no
  tenant (not their membership tenant); staff without an active workspace
  keep their membership; memoized per request (single tenant query).
- Staff `?tenant=` (explicit) wins over the viewed tenant in
  `_resolve_tenant` and the workspace archive.
- `SubscriptionViewSet` uses `_resolve_tenant` (it overrode the mixin and
  read `request.tenant`).
- SPA: deactivate / delete report the mutation and the landing separately
  (no "could not save" after a successful deactivate, no "switched to X" when
  2FA setup is pending); failed auto-activation shows a retry state;
  create-workspace selects the new workspace before reloading the list, one
  toast on activation failure, tenant errors on the field; per-tenant
  "last active workspace" copy; archive badge only without a viewed tenant.
- ARCHITECTURE: removed the contradiction about staff god-mode views.

## Review round 4 fixes
- SPA: a selected workspace that's no longer in the list counts as no
  selection (auto-activation / picker / retry take over) — no blank pages
  after a failed or 2FA-pending landing; landing failures clear the
  selection and go home; the retry button shows progress and the retry
  state only clears on success; create-workspace errors translated, plan
  limit via `workspace_limit` code, field errors without duplicate toasts;
  unreachable archive tenant badge removed.
- Backend: workspace plan-limit error carries `code: workspace_limit`;
  staff `?tenant=` writes only to active tenants; the memoized viewed tenant
  is dropped when `activate` changes the workspace mid-request.
- Tests: `?tenant=` exclusion / invalid / ignored for non-staff /
  subscription, plan-limit code.
- Docs: team API and ARCHITECTURE (`?tenant=` is API-only).

## Review round 5 fixes (last round — user: fix and stop)
- SPA: closing the 2FA modal without enrolling while nothing is selected
  shows the retry state (no blank page); the "couldn't switch you" toast is
  decided after the list reload (it may have auto-activated or moved to the
  retry state).
- Backend: deactivated tenants are read-only — staff `?tenant=` writes and
  god-mode archive restore / permanent delete answer `400 tenant_inactive`
  (`core.viewsets.ensure_tenant_writable`).
- Docs: tenants API (create 403 `workspace_limit`, archive actions), code
  list (`workspace_inactive`, `workspace_limit`, `tenant_inactive`).
- Tests: inactive tenant read-only (param and god-mode).
