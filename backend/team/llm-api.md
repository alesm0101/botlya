# Team API Reference

> Last updated: 2026-10-01

Members and invites of the caller's tenant/workspaces. All endpoints live
under `/api/team/`. Ownership rules follow the project criterion
(ARCHITECTURE.md, "Staff vs superuser"): **identity and ownership are
reserved for superusers (and the tenant's own owners); operational actions
stay available to staff.** Any ownership change attempted from an
impersonated (django-hijack) session — and accepting any invite — returns
`403 {"code": "hijacked_session"}`. Staff/superuser targets can only be
changed by a superuser (or themselves): `403 {"code": "protected_account"}`.
Ownership-level changes (owner invite create / resend, promoting, demoting or
removing an owner) re-authenticate the caller: send `current_password`
(see backend/api/llm-api-auth.md, "Re-authentication rule").

## Members

### GET /api/team/members/?workspace=<id>
- Auth: workspace admin, tenant owner, staff (workspace tab); without `workspace`: tenant owner / staff (platform tab).
  - "The caller's tenant" is `core.tenancy.viewed_tenant`: for platform staff the tenant of their active workspace (the one they're viewing), even when they belong to another tenant; staff whose active workspace is no longer usable have none; staff with no active workspace use their membership tenant if they have one. With no tenant at all the roster is empty (`200 []`) and member PATCH / DELETE without `workspace` answer `400 no_active_tenant`.
- Response 200: `[Member]`
- `Member`: `{id, public_id, email, username, first_name, last_name, is_tenant_owner, is_protected, is_active, last_login, memberships: [{workspace_id, workspace_name, role}]}`
  - `is_protected`: platform staff/superuser account — only superusers (or the account itself) can change it.
  - `username` is an optional display handle (`""` when unset). Display rule (SPA `shared/lib/user.ts`): full name → username → email.

### PATCH /api/team/members/<user_id>/
- Request: `{is_tenant_owner?, memberships?: [{workspace_id, role}]}`
- `is_tenant_owner` changes require tenant owner or **superuser** (plain staff → `403 {"code": "owner_promote_forbidden"}`).
- Response 200: `Member`

### DELETE /api/team/members/<user_id>/delete/[?workspace=<id>]
- With `workspace`: removes that workspace membership (workspace admins, owners, staff).
- Without `workspace` (tenant scope): removes the tenant membership.
  - Target is an **owner** → requires tenant owner or **superuser**; otherwise `403 {"code": "owner_remove_forbidden"}`. The last active owner can never be removed (400).
  - Target is a plain member → owners and staff.
- Response 204.

## Invites

### GET/POST /api/team/invites/
- POST request: `{email, is_tenant_owner?, memberships?: [{workspace_id, role}]}`; `email` is normalized (NFKC, lowercase, ASCII-only — 400 `{"email": [...], "code": "email_non_ascii" | "email_invalid"}` otherwise); 400 `member_exists` if the email already belongs to the tenant.
- `is_tenant_owner: true` requires tenant owner or **superuser** (`403 {"is_tenant_owner": ..., "code": "owner_promote_forbidden"}`). A pending invite for the same email → `400 {"email": ..., "code": "invite_pending_exists"}`.
- Response 201: invite.

### DELETE /api/team/invites/<invite_id>/
- Revoke. Staff may revoke any invite, including owner invites: revoking grants nothing.

### POST /api/team/invites/<invite_id>/resend/
- Rotates the token and re-sends. Owner invites require tenant owner or **superuser** (`403 {"code": "owner_invite_admin_forbidden"}`).

### POST /api/team/accept-invite/ · /invite-continuation/ · /pending-invite/2fa-setup/ · /pending-invite/2fa-confirm/
- Public, throttled, CSRF token required (see ARCHITECTURE.md "Invite tokens"). The 2FA confirm step answers 400 `invalid_otp` for a wrong code, 400 `setup_burned` once too many wrong codes burned the setup token (reopen the invitation link), `token_invalid` for a dead token / invitation and `setup_not_started`.
