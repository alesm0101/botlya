# Plan: Add per-workspace user roles (WorkspaceMembership)

**Task ID:** 86c9gpgf5
**Branch:** 86c9gpgf5/workspace-membership-roles
**Status:** IMPLEMENTED — bundled on branch `86c9d3tj3/i18n-option-b-refactor` (shared QA / single PR with the i18n refactor)

## Summary

Move the user role from a global `User.role` field to a per-(user, workspace) `WorkspaceMembership` row. Today, granting `editor` to a user implicitly grants it across every workspace of their tenant, because `WorkspaceViewSet.get_queryset()` (`backend/api/viewsets.py:83-89`) lists workspaces by tenant and `POST /workspaces/<id>/activate` lets the user switch to any of them. Per-workspace roles close that hole and align the model with the standard SaaS pattern (Slack / Notion / Figma / GitHub).

`User.tenant` stays as the fixed identity/billing binding. `User.workspace` stays as a pointer to the *currently active* workspace.

## Roles model — three scopes

```
Platform        Django built-ins:  is_superuser (Botlya team), is_staff (admin access)
Tenant          User.is_tenant_owner: bool       — cross-workspace authority
Workspace       WorkspaceMembership.role         — content authority per workspace
                  ∈ {admin, editor, viewer}
```

`superadmin` is **dropped** from the role enum. Today `superadmin` and `admin` have identical permission gating (`backend/core/permissions.py:50,69,88`); the only real "super" power is platform-level (`IsSuperAdmin` already requires `is_staff=True AND tenant=None`). Tenant ownership (create/delete workspaces, billing, invite users to the tenant) becomes an explicit boolean on `User`.

### What each workspace role can do

| Action | viewer | editor | admin |
|---|:-:|:-:|:-:|
| Read content (Pages, Products, Posts, Services, Bookings, Categories) | ✓ | ✓ | ✓ |
| Create / update content | | ✓ | ✓ |
| Delete content | | | ✓ |
| Edit workspace settings (locales, default_locale, …) | | | ✓ |
| Manage memberships of this workspace (add/remove users, change roles) | | | ✓ |
| Read API keys of the workspace | | ✓ | ✓ |
| Create / revoke API keys | | | ✓ |

Tenant-level actions (gated by `User.is_tenant_owner`, **not** workspace role):
- Create / delete workspaces inside the tenant
- Invite new users to the tenant (vs. add an existing tenant user to a workspace)
- Manage plan / billing / subscription
- Edit tenant profile

## Steps

1. **Add `WorkspaceMembership` model** to `backend/tenants/models.py`
   - Fields: `user` (FK User, related_name="memberships"), `workspace` (FK Workspace, related_name="memberships"), `role` (CharField, choices = `admin / editor / viewer`)
   - `unique_together = ("user", "workspace")`
   - Inherits `TimeStampedMixin`

2. **Add `is_tenant_owner: bool`** to `User` (`backend/accounts/models.py`)
   - Default `False`
   - Marks the user with cross-workspace authority within a tenant

3. **Generate schema migration** for `WorkspaceMembership` and `is_tenant_owner`

4. **Data migration** in the same migration (or a follow-up one)
   - For each existing `User`:
     - If `role == "superadmin"` → set `is_tenant_owner=True`; if they have a `workspace`, also create a `WorkspaceMembership(user, user.workspace, role="admin")`
     - If `role in ("admin", "editor", "viewer")` and they have a `workspace` → create `WorkspaceMembership(user, user.workspace, role=user.role)`
     - If no `workspace` → skip (orphan / platform user)

5. **Drop `role` field from User** (`backend/accounts/models.py`)
   - Run `makemigrations accounts` after data migration is applied
   - Remove `ROLE_CHOICES` constant (or keep only the workspace-level ones if reused)

6. **Cache role on request** in `backend/tenants/middleware.py`
   - After setting `request.workspace`, look up `WorkspaceMembership.objects.filter(user=request.user, workspace=request.workspace).first()` and set `request.role = membership.role` (or `None`)
   - Avoids per-permission DB hits

7. **Update permission classes** in `backend/core/permissions.py`
   - `IsTenantViewer` / `IsTenantEditor` / `IsTenantAdmin`: read `request.role` instead of `request.user.role`. Drop `superadmin` from `ALLOWED_ROLES`.
   - Add `IsTenantOwner` permission class: `request.user.is_tenant_owner is True` (for workspace creation/deletion, billing endpoints, member invites at tenant scope)
   - `IsSuperAdmin` keeps current behavior (`is_staff AND tenant is None`)

8. **Restrict workspace listing to memberships** (`backend/api/viewsets.py:83-89`)
   - `WorkspaceViewSet.get_queryset` returns `Workspace.objects.filter(memberships__user=request.user, active=True).distinct()` instead of filtering by tenant
   - Staff bypass remains: `Workspace.objects.all()` for `is_staff`
   - Workspace **creation/deletion** endpoints gated by `IsTenantOwner` (not workspace `admin`)

9. **Validate membership on activate** (`backend/api/viewsets.py:91-96`)
   - Before writing `request.user.workspace`, check `WorkspaceMembership.objects.filter(user=request.user, workspace=workspace).exists()`
   - Return 403 if no membership

10. **Expose per-workspace role in `/api/auth/me/`** (`backend/api/views_auth.py`)
    - Compute role from active workspace's membership and include in `_user_payload`
    - Also expose `is_tenant_owner` so the frontend can show/hide tenant-level UI
    - Same payload shape returned by `/workspaces/<id>/activate` so the frontend can update without a second request

11. **Frontend: refresh role on workspace switch**
    - `frontend/src/stores/workspace.ts:43` — after `activateWorkspace(id)` resolves, update auth store with the new `role` from the response
    - `frontend/src/stores/auth.ts` — `user.role` field is now per-workspace; ensure `setUser` is called with the new role on every switch
    - Add `user.is_tenant_owner` to the typed user payload; gate tenant-level UI on it

12. **Django admin: membership inline + tenant owner field**
    - Add `WorkspaceMembershipInline` to `UserAdmin` (in `backend/accounts/admin.py`) so memberships are managed from the user page
    - Remove the `role` form field from `UserAdmin`
    - Add `is_tenant_owner` to the User form/list display
    - Optionally also expose memberships from `WorkspaceAdmin` (mirror inline)

13. **Tests**
    - New helper/factory `create_user_with_membership(workspace, role)` in test utils
    - Update every test that builds users with `role=` to also create a membership
    - Drop tests that rely on `role="superadmin"` being a tenant-level concept; replace with `is_tenant_owner=True`
    - Add tests for: activate-without-membership returns 403; workspace list excludes non-member workspaces; permission classes resolve role per active workspace; `IsTenantOwner` gates the right endpoints; data migration converts users correctly

14. **Update `docs/ARCHITECTURE.md`**
    - Roles section: document the three scopes (platform / tenant / workspace) and the matrix of what each workspace role can do
    - Update the "User has both tenant + workspace FKs" decision row to mention memberships and `is_tenant_owner`

## Files to create/modify

- `backend/tenants/models.py` — add WorkspaceMembership
- `backend/tenants/migrations/` — schema + data migration
- `backend/accounts/models.py` — remove `role`, add `is_tenant_owner`
- `backend/accounts/migrations/` — drop `role`, add `is_tenant_owner`
- `backend/tenants/middleware.py` — set `request.role` from active membership
- `backend/core/permissions.py` — read role from `request.role`; add `IsTenantOwner`; drop `superadmin` from ALLOWED_ROLES
- `backend/api/viewsets.py` — `WorkspaceViewSet.get_queryset` + `activate` validation; gate create/destroy on `IsTenantOwner`
- `backend/api/views_auth.py` — `/auth/me/` payload exposes active-workspace role + `is_tenant_owner`
- `backend/api/serializers.py` — if a Workspace serializer needs to surface user's role
- `backend/accounts/admin.py` — `WorkspaceMembershipInline`, drop `role` field, add `is_tenant_owner`
- `backend/tenants/admin.py` — optional reverse inline on WorkspaceAdmin
- `backend/*/tests/` — update factories and tests across apps
- `frontend/src/lib/auth.ts` — typing of `user.role` (per-workspace) and `user.is_tenant_owner`
- `frontend/src/lib/workspaces.ts` — typing of activate response
- `frontend/src/stores/auth.ts` — refresh role on switch
- `frontend/src/stores/workspace.ts` — propagate new role from activate response
- `docs/ARCHITECTURE.md` — roles/permissions section

## Dependencies

- None (no new packages)

## Risks / Considerations

- DB has only ~2 test users today → data migration is trivial. This is the right moment to do it before more users / workspaces exist.
- Decision: **drop `superadmin`**. Tenant-level authority becomes `User.is_tenant_owner: bool`. Platform-level authority stays on Django's `is_superuser`.
- Out of scope: per-resource granularity (`admin` of Pages but `viewer` of Products) — overengineering for now.
- Out of scope: multiple `tenant_role` values (`owner`, `billing_admin`, etc.) — start with a single boolean; promote to enum if/when a second role becomes necessary.
- Frontend must re-render permission-gated UI elements when the active workspace changes; verify any `useAuth().user.role` consumers don't cache stale values.
- `request.role` cache must be invalidated if `WorkspaceMembership` is mutated mid-request (rare; out of scope).
