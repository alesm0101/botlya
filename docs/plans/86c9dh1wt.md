# Plan: Team management — invite + manage collaborators

**Task ID:** 86c9dh1wt
**Branch:** `86c9dh1wt/team-management`
**Status:** IMPLEMENTED

## Summary

Dedicated `/team` page in the dashboard with **two tabs** (Workspace + Platform) mirroring the `/settings` pattern. Workspace tab is scoped to the active workspace's members and pending invites; Platform tab is tenant-wide (visible only to owners + Django staff). Token-based invite flow with email delivery, accept-invite public page, audit log entries for every team mutation. Tenant 2FA enforcement (already shipped) automatically applies to invitees on first login.

**Critical security rule**: every endpoint enforces permissions independently — backend NEVER trusts the UI. The frontend gates control visibility/UX; the backend re-verifies on every call.

## Decisions (locked)

| | |
|---|---|
| **A. Role model** | Keep what exists. `WorkspaceMembership.role` (admin/editor/viewer) per workspace + `User.is_tenant_owner` (boolean) at tenant scope. No new "tenant admin" role. |
| **B. Multi-workspace** | Already supported via `WorkspaceMembership` M2M. No schema migration on User. |
| **C. Who can invite (and scope)** | Django staff: any tenant, any workspace. Tenant owner: any workspace of their own tenant + can promote to `is_tenant_owner`. Workspace admin: only workspaces where they have `role="admin"` membership. |
| **D. UI** | Dedicated page `/team` with two tabs, same visual pattern as `/settings`. **Workspace tab**: members + pending invites of `active_workspace`. **Platform tab**: tenant-wide members + invites. |
| **E. Race + dupe checks** | Validate at invite-time against existing `User.email` AND pending `Invite.email` for same tenant. Re-validated at accept-time. Unique constraint covers concurrency. |
| **F. Existing User on accept** | If a user with the invite email already exists, link memberships idempotently (don't duplicate, don't create). Tenant ownership flag also flipped if invite specified it. |
| **G. List composition (Workspace tab)** | Users with explicit `WorkspaceMembership(workspace=active)` PLUS tenant owners shown with a "Tenant owner" badge (read-only — workspace admin can't edit or remove a tenant owner from this view). |
| **H. Auditing** | Yes, in this PR. AuditLog uses existing actions (`create` / `update` / `delete`); the `model_name` differentiates ("Invite", "User", "WorkspaceMembership"). |
| **I. Email verification on accept** | Mark `EmailAddress.verified=True` on accept (delivery of the invite IS the verification). |
| **J. Token rotation on resend** | Rotate. Old token becomes invalid. |
| **K. Revoke pending invite** | Yes. `DELETE /invites/<id>/` sets `status="revoked"`; token check at accept-time confirms `status="pending"`. |
| **L. Single PR** | Ship all of it together. |
| **M. Per-tab actions** | Workspace tab: Edit role (this workspace only) / Remove from this workspace (drops `WorkspaceMembership`). Platform tab: Edit memberships (full grid) / Toggle `is_tenant_owner` (owner+staff only) / Remove from tenant (drops all memberships + sets `tenant=None`). |
| **N. Sidebar nav** | "Team" entry visible if user has access to **at least one** tab in the active workspace (workspace admin OR tenant owner OR staff). |
| **O. Endpoint shape** | Same set with scope param: `?workspace=<id>` filters to that workspace and accepts workspace admin permission; without the param the endpoint returns tenant-wide and requires owner/staff. |
| **P. Defense-in-depth** | Every endpoint runs its own permission check. Frontend gates are UX-only; do NOT rely on them. Forbidden responses are consistent: 403 when authenticated but not authorized, 404 when the resource exists but the caller can't see it (avoids enumeration). |

## Steps

### Backend

#### 1. New `team` app

- `backend/team/__init__.py`, `apps.py`, `models.py`, `admin.py`, `serializers.py`, `permissions.py`, `views.py`, `urls.py`, `migrations/`.
- `backend/team/tests/test_invites.py`, `test_members.py`, `test_accept.py`.
- Add `"team"` to `INSTALLED_APPS`.

#### 2. `Invite` model (+ join table)

```python
class Invite(TimeStampedMixin):
    INVITE_STATUSES = [
        ("pending", "Pending"),
        ("accepted", "Accepted"),
        ("revoked", "Revoked"),
        ("expired", "Expired"),  # set lazily on read
    ]
    id = UUIDField(primary_key=True, default=uuid.uuid4)
    tenant = ForeignKey(Tenant, on_delete=CASCADE, related_name="invites")
    email = EmailField()
    is_tenant_owner = BooleanField(default=False)
    invited_by = ForeignKey(User, null=True, on_delete=SET_NULL, related_name="+")
    token = CharField(max_length=64, unique=True, db_index=True)
    expires_at = DateTimeField()
    status = CharField(max_length=10, choices=INVITE_STATUSES, default="pending")
    accepted_at = DateTimeField(null=True, blank=True)

    class Meta:
        constraints = [
            UniqueConstraint(
                fields=["tenant", "email"],
                condition=Q(status="pending"),
                name="unique_pending_invite_per_tenant_email",
            ),
        ]


class InviteWorkspaceRole(models.Model):
    invite = ForeignKey(Invite, on_delete=CASCADE, related_name="workspace_roles")
    workspace = ForeignKey(Workspace, on_delete=CASCADE)
    role = CharField(max_length=10, choices=WorkspaceMembership.ROLE_CHOICES)
    class Meta:
        unique_together = ("invite", "workspace")
```

- Token: `secrets.token_urlsafe(32)` → ~43 chars. Default TTL 7 days.

#### 3. Permissions (`team/permissions.py`)

Helpers (NOT DRF permission classes — those are too coarse for the workspace-scope checks):

```python
def admin_workspace_ids(user) -> set[UUID]:
    """Workspace IDs the user can administer."""
    if user.is_staff:
        # Cross-tenant in /admin; in SPA we still scope by user.tenant.
        if user.tenant_id:
            return set(Workspace.objects.filter(tenant_id=user.tenant_id).values_list("id", flat=True))
        return set()
    if user.is_tenant_owner and user.tenant_id:
        return set(Workspace.objects.filter(tenant_id=user.tenant_id).values_list("id", flat=True))
    return set(WorkspaceMembership.objects.filter(user=user, role="admin").values_list("workspace_id", flat=True))

def can_view_workspace_team(user, workspace) -> bool:
    """Workspace tab visibility."""
    if user.is_staff:
        return True
    if user.is_tenant_owner and workspace.tenant_id == user.tenant_id:
        return True
    return WorkspaceMembership.objects.filter(user=user, workspace=workspace, role="admin").exists()

def can_view_platform_team(user) -> bool:
    """Platform tab visibility."""
    return user.is_staff or (user.is_tenant_owner and user.tenant_id is not None)

def can_promote_to_tenant_owner(user) -> bool:
    return user.is_staff or user.is_tenant_owner
```

Each view enforces these helpers BEFORE doing any DB work or returning anything that could leak existence.

#### 4. Endpoints (`team/views.py`)

All require `IsAuthenticated` baseline. Backend permission checks per endpoint:

| Endpoint | Permission |
|---|---|
| `GET /api/team/members/?workspace=<id>` | `can_view_workspace_team(user, workspace)`. Without `?workspace=` param → `can_view_platform_team(user)`. |
| `PATCH /api/team/members/<user_id>/` | Body specifies which scope is being mutated. Tenant-level changes (`is_tenant_owner`, cross-workspace memberships) require `can_view_platform_team`. Workspace-level changes only require `workspace_id ∈ admin_workspace_ids(user)`. Detailed validation per field. |
| `DELETE /api/team/members/<user_id>/?workspace=<id>` | With `?workspace=`: drop only the `WorkspaceMembership` for that workspace. Caller must have `workspace_id ∈ admin_workspace_ids`. Without param: full tenant removal — requires `can_view_platform_team`. Last-tenant-owner guard fires here. |
| `GET /api/team/invites/?workspace=<id>` | Filter to invites whose `workspace_roles` includes the workspace. `can_view_workspace_team(user, workspace)`. Without param: all tenant invites + `can_view_platform_team`. |
| `POST /api/team/invites/` | Body: `{email, is_tenant_owner?, memberships: [{workspace_id, role}]}`. Backend validates: email well-formed; not already a `User`; no pending invite for `(tenant, email)`; every workspace_id ∈ `admin_workspace_ids(user)`; `is_tenant_owner` only allowed if `can_promote_to_tenant_owner`. Sends email. |
| `POST /api/team/invites/<id>/resend/` | Caller must be able to view the invite (workspace overlap OR platform). Rotates token + refreshes `expires_at` + re-sends. |
| `DELETE /api/team/invites/<id>/` | Same visibility rule as resend. Sets `status="revoked"`. |
| `POST /api/team/accept-invite/` | **Public** (`AllowAny`). Token-based. |

**Accept-invite specifics**:
- Body: `{token, first_name?, last_name?, password?}`.
- Look up invite by token + `status="pending"` + `expires_at > now()`.
  - Not found → 400 (covers invalid + already-accepted + revoked).
  - Expired → 410 + sets `status="expired"`.
- Check `User.objects.filter(email__iexact=invite.email).first()`:
  - Exists in another tenant → 409 with detail.
  - Exists in the same tenant or no tenant → use that user; require login (don't accept password). Frontend handles.
  - Doesn't exist → require `password` + `first_name`. Create user with `tenant=invite.tenant`, `is_tenant_owner=invite.is_tenant_owner`.
- Create `WorkspaceMembership` rows from `invite.workspace_roles`. Idempotent (`update_or_create`).
- Mark `EmailAddress(user=user, email=invite.email)` `verified=True, primary=True`. Create if missing.
- Set `invite.status="accepted"`, `accepted_at=now()`.
- `login(request, user)` with allauth backend.
- Audit entry.
- Tenant 2FA check: if `tenant.require_2fa` AND user has no confirmed TOTP → return `{requires_2fa_setup: True, setup_token}` (mirrors `login_view`).
- Otherwise return `{user: <_user_payload>}`.

#### 5. Audit entries

- Invite create → `action="create"`, `model_name="Invite"`, `object_repr=invite.email`, `metadata={"invited_by": str(user.pk), "workspace_count": N, "is_tenant_owner": bool}`.
- Invite accept → `action="update"`, `model_name="Invite"`, `metadata={"user_id": str(new_or_linked_user.pk)}`.
- Invite resend → `action="update"`, `model_name="Invite"`, `metadata={"token_rotated": True}`.
- Invite revoke → `action="delete"`, `model_name="Invite"`.
- Member role change → `action="update"`, `model_name="User"`, `metadata={"changed_fields": {...}}`.
- Workspace membership add/remove → `action="create"/"delete"`, `model_name="WorkspaceMembership"`, `metadata={"workspace_id": ..., "role": ...}`.
- Member removed from tenant → `action="delete"`, `model_name="User"`, `metadata={"removed_from_tenant": str(tenant.pk)}`.

#### 6. Email template

`backend/templates/team/invite_email_subject.txt` and `..._message.txt` — generic body, link to `<FRONTEND_URL>/accept-invite?token=...`. Same delivery channel as password reset.

#### 7. URLs (`team/urls.py`)

```python
urlpatterns = [
    path("members/", views.members_list_create),  # GET only
    path("members/<uuid:user_id>/", views.member_detail),  # PATCH/DELETE
    path("invites/", views.invites_list_create),  # GET/POST
    path("invites/<uuid:invite_id>/", views.revoke_invite),  # DELETE
    path("invites/<uuid:invite_id>/resend/", views.resend_invite),
    path("accept-invite/", views.accept_invite),
]
```

Wired under `/api/team/` in `backend/api/urls.py`.

#### 8. Backend tests (~30)

**Permission tests** (the most important — defense-in-depth):
- Editor / viewer / non-member callers → 403 on every team endpoint except accept-invite.
- Workspace admin of A cannot list/edit/invite to workspace B.
- Workspace admin cannot promote to is_tenant_owner.
- Workspace admin cannot delete from tenant (only from their workspace).
- Workspace admin cannot view Platform-scope endpoints (no `?workspace=` param).
- Tenant owner can do everything within their tenant.
- Anonymous → 403 on all team endpoints except accept-invite.
- Invite endpoints leak no info on 403 (no resource details in response).

**Member endpoints**:
- list_members workspace-scoped: returns memberships + tenant owner badge.
- list_members tenant-scoped: returns all users.
- patch_member workspace-scope changes role for a single workspace.
- patch_member tenant-scope changes is_tenant_owner.
- delete_member workspace-scope drops membership.
- delete_member tenant-scope drops all + sets tenant=None.
- Last-owner guard: refuses removing the sole owner.

**Invite endpoints**:
- create_invite happy path + email sent.
- create_invite: email already a user → 400.
- create_invite: pending invite already exists → 400.
- create_invite: workspace admin can only invite to their workspaces.
- create_invite: workspace admin cannot promote to is_tenant_owner.
- create_invite: workspace admin cannot invite to a workspace they don't admin (even if it's in their tenant).
- list_invites workspace-scoped vs tenant-scoped.
- resend_invite rotates the token.
- revoke_invite sets status="revoked"; subsequent accept fails.

**Accept-invite (public)**:
- Happy path (new user) creates user + memberships + EmailAddress.verified, marks accepted, logs in.
- Happy path (existing user same tenant) links memberships idempotently, no password required.
- Existing user in another tenant → 409.
- Expired → 410 + status flips to "expired".
- Revoked → 400.
- Already accepted (token reuse) → 400.
- Tenant `require_2fa=True` → returns `requires_2fa_setup` instead of completing.

### Frontend

#### 9. `src/lib/team.ts` — typed wrappers

```ts
listMembers(scope: { workspace?: string }): Promise<Member[]>
updateMember(userId: string, payload: UpdatePayload): Promise<Member>
removeMember(userId: string, scope: { workspace?: string }): Promise<void>
listInvites(scope: { workspace?: string }): Promise<Invite[]>
createInvite(payload: CreateInvitePayload): Promise<Invite>
resendInvite(inviteId: string): Promise<void>
revokeInvite(inviteId: string): Promise<void>
acceptInvite(payload): Promise<AcceptResult>
```

Types reflect the API contract. `AcceptResult = AuthUser | { requires_2fa_setup: true, setup_token: string }`.

#### 10. `src/pages/team/TeamPage.tsx`

- Two tabs (`Tabs` from shadcn) following the `/settings` pattern: "Workspace" + "Platform".
- Tab visibility: derived from helpers in `lib/permissions.ts`:
  - `canViewWorkspaceTeam(user, activeWorkspace)`
  - `canViewPlatformTeam(user)`
- If user can only see one tab → render that one without tabs (cleaner). If both → render the tab strip.
- Each tab renders `<MembersList>` + `<PendingInvitesList>` + an "Invite member" button.

#### 11. `src/pages/team/InviteMemberModal.tsx`

- URL-driven via `useUrlModal('invite-member')`.
- `react-hook-form` + zod:
  - `email`: required, valid email.
  - `is_tenant_owner`: boolean, only visible if `canPromoteToOwner(user)`.
  - `memberships`: array of `{workspace_id, role, selected}`. UI = each workspace caller can admin is a row with checkbox + workspace name + role select.
  - At least one selected workspace OR `is_tenant_owner=true` required.
- Pre-selection logic: if opened from Workspace tab, the active workspace is pre-checked with role "viewer" (default). If from Platform tab, nothing pre-selected.
- 400 errors map inline.

#### 12. `src/pages/team/EditMemberModal.tsx`

Pre-populated with current memberships. Workspaces outside `admin_workspace_ids(user)` shown read-only (greyed out) — the workspace admin can't change them.

#### 13. `src/pages/auth/AcceptInvitePage.tsx`

- Public route `/accept-invite` (reads `?token=...`).
- Two paths in component state:
  - New user (email not registered): show form (first_name, last_name, password).
  - Existing user: show "click to accept" button only.
- Backend response handling: `requires_2fa_setup` → switch to forced-setup flow (reuses `Setup2FAModal` like the login flow does).
- Errors: invalid/expired/revoked → friendly screen with "Go to login" link.

#### 14. Sidebar nav

Add a "Team" entry between "Settings" and any other admin entries. Visible if `canViewWorkspaceTeam || canViewPlatformTeam` for the active workspace.

#### 15. `src/lib/permissions.ts`

Add helpers:
```ts
canViewWorkspaceTeam(user, workspace): boolean
canViewPlatformTeam(user): boolean
canPromoteToOwner(user): boolean
adminWorkspaceIds(user): Set<string>
```

Used by sidebar visibility, tab visibility, modal field gating, action button gating.

#### 16. i18n

New keys under `team.*` and `auth.acceptInvite.*` in en + es. ~50 keys total.

#### 17. Router

Register:
- `/team` (inside `<DashboardLayout />`, gated client-side; backend-gated regardless).
- `/accept-invite` (public, no layout — same pattern as `/confirm-email/:key`).

### Documentation

#### 18. `docs/ARCHITECTURE.md`

New subsection "Team management":
- Models (`Invite` + `InviteWorkspaceRole`).
- Permission matrix (Django staff / tenant owner / workspace admin / non-admin) — table.
- Email flow (invite link → accept → tenant 2FA forced setup if applicable).
- AuditLog usage for team events.
- "Defense-in-depth" note: every endpoint enforces its own permission check.

## Files to create / modify

**New:**
- `backend/team/` whole package (~10 files).
- `backend/team/migrations/0001_initial.py` (auto-generated).
- `backend/templates/team/invite_email_subject.txt`, `invite_email_message.txt`.
- `backend/team/tests/test_invites.py`, `test_members.py`, `test_accept.py`, `test_permissions.py`.
- `frontend/src/lib/team.ts`.
- `frontend/src/pages/team/TeamPage.tsx`.
- `frontend/src/pages/team/InviteMemberModal.tsx`.
- `frontend/src/pages/team/EditMemberModal.tsx`.
- `frontend/src/pages/team/MembersList.tsx`.
- `frontend/src/pages/team/PendingInvitesList.tsx`.
- `frontend/src/pages/auth/AcceptInvitePage.tsx`.
- `docs/plans/86c9dh1wt.md` (this file).

**Modified:**
- `backend/config/settings.py` — `INSTALLED_APPS`.
- `backend/api/urls.py` — include team URLs.
- `frontend/src/router.tsx` — `/team` + `/accept-invite`.
- `frontend/src/components/layout/Sidebar.tsx` (or wherever nav lives) — Team entry.
- `frontend/src/lib/permissions.ts` — new helpers.
- `frontend/src/i18n/locales/en.json`, `es.json` — new keys.
- `docs/ARCHITECTURE.md` — Team management subsection.

## Dependencies

None.

## Risks / Considerations

- **Email enumeration**: list endpoints leak no email info to non-authorized callers (403 with no body). Create-invite returns 400 "already a user" but that's only visible to a team admin who already has tenant-scope access. Acceptable.
- **Race condition on create-invite vs sign-up**: unique constraint on `(tenant, email, status="pending")` covers concurrent invites. Existing-user check at create-time AND accept-time.
- **Tenant 2FA flow on accept**: covered by returning `{requires_2fa_setup, setup_token}` instead of `{user}`.
- **Email send failure on invite**: best-effort. Invite is created either way; resend covers temporary SMTP issues.
- **Workspace admin promoting to tenant owner**: explicitly blocked in backend regardless of UI.
- **"Last tenant owner" guard**: enforced in `delete_member` (tenant-scope) AND in `patch_member` when toggling `is_tenant_owner=False` on the sole owner.
- **Token leak**: 7-day TTL + single-use (status flips to accepted) + revoke-able. Token-bearing URL ends up in browser history; mitigated by short TTL + accept consuming the invite.
- **Hijack interaction**: hijacked staff CAN use team endpoints as if they were the impersonated user (Django session attribution). AuditLog entries already attribute to the impersonating staff via the existing hijack signals — invite/role changes during hijack are traceable.
- **Auditing volume**: team mutations are infrequent, AuditLog rows are cheap.

## Acceptance criteria

- [ ] All decisions A–P captured at the top of the plan and reflected in code.
- [ ] `Invite` + `InviteWorkspaceRole` models with migration.
- [ ] All 7 endpoints work; permissions enforced at workspace + tenant scope independently.
- [ ] Accept-invite handles: new user, existing user (same tenant or no tenant), expired, revoked, already-accepted, tenant-2FA-required forced-setup.
- [ ] AuditLog entries written for every mutation listed in step 5.
- [ ] `/team` page with two tabs, each showing members + invites with appropriate actions.
- [ ] Invite modal scopes workspaces to `admin_workspace_ids`; `is_tenant_owner` toggle only visible for owner+staff.
- [ ] Edit modal greys out workspaces outside the caller's admin scope.
- [ ] Sidebar shows "Team" entry only when at least one tab is visible to the user.
- [ ] **Defense-in-depth**: every backend endpoint independently enforces permissions; tested with explicit permission matrix tests covering each role × each endpoint.
- [ ] Backend test suite green (~30 new tests).
- [ ] Frontend `pnpm tsc -b --noEmit` and `pnpm lint` green.
- [ ] All new i18n keys exist in both en.json and es.json.
- [ ] `ARCHITECTURE.md` documents the team subsystem + permission matrix.
