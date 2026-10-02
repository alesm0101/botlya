# Plan: Django admin — Add user form asks for email instead of username

**Task ID:** 123nx3khtwx
**Branch:** 123nx3khtwx/admin-add-user-email
**Status:** IMPLEMENTED

## Summary

`accounts.User` switched to `USERNAME_FIELD = "email"` in 86c9m4egd, but the
admin was left on Django's stock creation form: `UserAdmin.add_form` is
`AdminUserCreationForm` (`Meta.fields = ("username",)`) and `add_fieldsets`
extends `BaseUserAdmin.add_fieldsets` (`username, usable_password, password1,
password2`). The "Add user" page therefore has no email field. Admins type the
email into Username, `User.save()` injects `placeholder-<hex>@test.invalid`,
and the new user can't log in to the SPA.

Fix: a project-specific admin creation form keyed on `email`, and admin
fieldsets/ordering aligned with email-as-identifier.

## Steps

1. **`accounts/forms.py` (new)** — `UserAdminCreationForm(AdminUserCreationForm)`:
   - `Meta(AdminUserCreationForm.Meta)`: `model = User`, `fields = ("email",
     "first_name", "last_name")` (drops the inherited
     `field_classes = {"username": UsernameField}`). First/last name are
     optional (model has `blank=True`); asked at creation so a new user is
     complete without a second edit.
   - `clean_email()`: `strip().lower()` (later: `accounts.emails.normalize_email`, NFKC + ASCII-only — review fix 8),
     then reject if `User.objects.filter(email__iexact=email).exists()` with a
     field error ("A user with that email already exists.") — a clean form
     error instead of relying on the DB unique constraint (IntegrityError /
     generic unique message). `__iexact` also covers legacy mixed-case rows.
   - Keeps everything else from `AdminUserCreationForm`: `usable_password`
     toggle, password1/password2, password validators, autofocus on
     `USERNAME_FIELD` (now email).
2. **`accounts/admin.py`**:
   - `add_form = UserAdminCreationForm`.
   - `add_fieldsets`: `(None, {"classes": ("wide",), "fields": ("email",
     "first_name", "last_name", "usable_password", "password1", "password2")})` + the existing
     "Workspace" section (`active_workspace`). Built explicitly instead of
     `BaseUserAdmin.add_fieldsets + ...` so Django's `username` can't leak back.
   - `fieldsets` (change form): move `email` into the first section next to
     `password` (it's the login identifier) and keep `username` in
     "Personal info" as the optional display handle. Built explicitly for the
     same reason.
   - `ordering = ("email",)` (Django's default `("username",)` sorts by an
     optional, mostly-empty field).
3. **Tests — `accounts/tests/test_admin.py` (new)**:
   - Form: exposes `email`, `first_name`, `last_name`, not `username`; email
     required, names optional.
   - Form: normalizes `"  Alex@Example.COM "` → `alex@example.com`.
   - Form: rejects a duplicate email differing only in case.
   - Admin add view (logged in as superuser, `client.post` to
     `admin:accounts_user_add`): creates the user with the real email (no
     `@test.invalid` placeholder), first/last name saved, password usable and
     correct.
   - Admin add view GET renders an `email` input and no `username` input.
   - Change view still renders `username` (editable display handle).
4. **Validate** — `docker compose exec backend python manage.py test`.

## Files to create/modify

- `backend/accounts/forms.py` — new `UserAdminCreationForm`.
- `backend/accounts/admin.py` — `add_form`, explicit `add_fieldsets` / `fieldsets`, `ordering`.
- `backend/accounts/tests/test_admin.py` — new tests.
- `docs/plans/123nx3khtwx.md` — this plan.

## Dependencies

- None.

## Out of scope

- Fixing already-created users with placeholder emails (being done manually in
  the admin change form).
- SPA / allauth flows (they already send email).
- `createsuperuser` (already prompts for email via `USERNAME_FIELD`).
- ~~No model or migration changes.~~ Superseded by review fix 4 (migration `accounts/0014`).

## Risks / Considerations

- The admin URL is configurable (`DJANGO_ADMIN_URL`); tests use
  `reverse("admin:accounts_user_add")`, not a hardcoded path.
- django-axes wraps authentication; tests log in with `client.force_login` to
  avoid axes/request coupling.
- `AdminUserCreationForm` is Django's documented extension point; subclassing
  (not copying) keeps password validation and the "usable password" toggle in
  sync with future Django upgrades.

## Adversarial review fixes (approved by user: "arregla todo")

Findings from `/_adversarial-review` on PR #69, all fixed in this PR:

1. **High — no allauth `EmailAddress` for admin-created users.** With
   `SOCIALACCOUNT_EMAIL_AUTHENTICATION_AUTO_CONNECT=True`, allauth wipes the
   password on the first Google login when no verified `EmailAddress` exists.
   `UserAdmin.save_model` now calls `accounts.emails.sync_primary_email_address`
   on create and whenever the email changes: the user ends with exactly one
   `EmailAddress`, verified + primary (same end state as `accept_invite` and
   the SPA email-change confirm flow).
2. **High — change form 500 on case-only duplicate email.** New
   `UserAdminChangeForm(UserChangeForm)` with the same `clean_email` as the
   add form (excluding the edited user).
3. **Medium — duplicate check ignored `EmailAddress`.** Shared
   `accounts.emails.email_in_use()` checks `User.email` AND other users'
   verified `EmailAddress` rows (iexact), like `request_email_change_view`.
4. **Medium — race between `exists()` and `save()`.** DB-level
   `UniqueConstraint(Lower("email"))` on `User` (migration 0014). The form
   check stays for a friendly error; the constraint guarantees integrity.
5. *(Superseded by item 14: an unreachable workspace is now reassigned to `default_workspace()`, not just cleared.)* **Medium — `active_workspace` without membership.** After inlines are
   saved (`save_related`), if the user can't access `active_workspace`
   (not staff, no `WorkspaceMembership`, not owner of its tenant) it is reset
   to `None` with an admin warning. One-step creation with an inline
   membership keeps working.
6. **Medium — admin mutations not audited.** `save_model` / `delete_model` /
   `delete_queryset` / `save_formset` write `core.AuditLog` rows
   (`metadata.source = "admin"`, `changed_fields` = field names only, never
   values) for User, TenantMembership and WorkspaceMembership.
7. **Medium — no end-to-end test.** Test: create in admin → `POST
   /api/auth/login/` succeeds.
8. **Low — email normalization.** NFKC + strip + lower; non-ASCII addresses
   rejected (homoglyph domains). Messages and fieldset titles via
   `gettext_lazy`.
9. **Low — test gaps.** usable_password=false, password mismatch, weak
   password, empty email, duplicate via the add view, exact error message.
10. **Pre-existing (security) — password reset URL with a valid token logged
    at INFO and hardcoded `http://localhost:5173`.** `forgot_password_view`
    now builds the URL from `settings.FRONTEND_URL` and logs only the user id.
11. **Pre-existing (frontend nits).** JSDoc on `AuthUser.username` (optional
    display handle, `""` when unset); `userDisplayName` trims `username`
    like `userInitials`.

12. **Follow-up (user request) — `PostSerializer.author_username` →
    `author_name`.** `username` is now an optional, usually empty display
    handle, so `author_username` returned `""` for most authors. Replaced by
    `author_name`: full name, else username, else `null` — never the email
    (posts can be public). No consumer existed (no FE, only
    `blog/llm-api.md`), and there is no production DB, so the contract change
    is free now. `PostViewSet` selects `author` to avoid an N+1.
13. **Follow-up (user request) — `createsuperuser` EmailAddress.**
    `UserManager.create_superuser` also calls `sync_primary_email_address`,
    so a superuser created from the CLI gets the same verified primary
    allauth `EmailAddress` as admin-created users. `create_user` is left
    alone: it backs 100+ test fixtures and every production flow
    (invites, admin) already creates the row explicitly.

## Second adversarial review fixes (approved by user: "arregla todo")

High:
14. **Owner created in the admin had no active workspace → 403 everywhere.**
    New `User.default_workspace()` (WorkspaceMembership first, else a
    workspace of a tenant the user owns). `/api/auth/me/` uses it for the
    auto-assign (owners were missing), and `UserAdmin.save_related` sets it
    when `active_workspace` is empty or unreachable (audited,
    `reason: default|unreachable`).
15. **Non-superuser staff could take over a superuser via email change.**
    `UserAdmin`: `is_staff`, `is_superuser`, `groups`, `user_permissions`
    are read-only for non-superusers, and non-superusers cannot change or
    delete staff/superuser accounts (incl. the password page).
16. **N+1 on `author_name` in `PostViewSet.trash`.** `select_related("author")`
    + query-count test.

Medium / Low:
17. Admin email change: the previous address gets a notice email and the
    audit row records `email_change: {from, to}`. The address stays verified
    (the admin vouches for it; superuser accounts are protected by 15).
    A case-only edit is not treated as an email change (no sync, no notice).
18. Admin password change (`user_change_password`) is audited.
19. `delete_model` / `delete_queryset` run in `transaction.atomic()` and also
    log the cascaded TenantMembership / WorkspaceMembership deletes.
20. `create_superuser` rejects an email already used by another user's
    verified `EmailAddress` (clean `ValueError` instead of IntegrityError).
21. `email_in_use` looks up `User` with `Lower("email")` so it can use the
    `accounts_user_email_ci_unique` index (`__iexact` compiles to UPPER).
22. `core.frontend.frontend_url()` replaces every `urljoin(FRONTEND_URL, ...)`
    and f-string concatenation (reset, confirm-email, invite, adapter
    redirects): keeps a path prefix in `FRONTEND_URL`. New deploy check
    `core.W001` warns when `FRONTEND_URL` is not https (`check --deploy`).
    The email-confirmation URL is only logged when `DEBUG`.
23. `forgot_password_view` pads both branches to
    `FORGOT_PASSWORD_MIN_RESPONSE_SECONDS` (default 0.5s) — no timing oracle.
24. `normalize_email` (NFKC + ASCII-only) is also applied to invites
    (`InviteCreateSerializer.validate_email`) and the SPA email change.
25. Audit log API returns the actor's `first_name` / `last_name` (trimmed,
    blank → null). FE: one display-name rule (`lib/user.ts` `userDisplayName`
    / `userInitials`, typed on a shared `PersonName`) used by the header,
    mobile menu, team members list and audit log; the email line is hidden
    when it would repeat the display name.
26. Docs: `blog/llm-api.md` post shape (translations[], workspace,
    nullable `author_name`), `core/llm-api.md` audit actor shape.

Not done:
- Frontend unit tests for `lib/user.ts`: the frontend has no test runner
  configured yet (no Vitest in `package.json`).
- Staff users without a tenant: the SPA/backend context mismatch (random
  "Default" workspace, `request.tenant` None, cross-tenant lists, failing
  creates) predates this PR and needs a tenant-resolution + SPA redesign →
  ClickUp 123nx3khxkr.

Done after the second review: the pre-existing `active_workspace` help_text
drift moved out of 0014 into its own migration
`0015_alter_user_active_workspace_help_text` (0014 = constraint only; 0014
was already applied in dev, so it keeps its name).

## Final adversarial review fixes (approved by user)

Decisions (user):
- **Staff vs superuser — option B.** Criterion: identity (email, password)
  and ownership (tenant owners) are reserved for superusers; everything
  operational stays with staff. Documented in ARCHITECTURE.md and the
  backend guide.
- **`FRONTEND_URL` with a path prefix — real support** (`basename`).

High:
27. Forgot-password: removed the `time.sleep` padding; mail goes through
    `core.mail.send_mail_quietly` (background thread, errors logged, never
    raised) so status/timing are identical whether or not the account exists.
    New per-email throttle (`ForgotPasswordEmailThrottle`, hashed email) and
    DRF `NUM_PROXIES` (`DRF_NUM_PROXIES`, default 0) so a forged
    `X-Forwarded-For` can't mint new per-IP buckets.
28. Admin email-change notice sent via `transaction.on_commit` +
    `send_mail_quietly`, and no longer discloses the new address.

Staff vs superuser (B):
29. Admin: non-superusers can't change an existing user's email (read-only),
    can't use the password page (403; field hidden), can't write
    `TenantMembership` (inline + standalone admin via
    `SuperuserOnlyWriteMixin`), keep the privilege-field restrictions, and can
    now edit their own non-identity fields. `can_promote_to_tenant_owner`
    requires `is_superuser` (not `is_staff`); `/me` exposes `is_superuser`;
    SPA `canPromoteToOwner` follows.

Medium / Low:
30. `default_workspace()` skips soft-deleted workspaces and inactive tenants.
31. Email-change request and confirm use `email_in_use()` (same rule as the
    admin); non-string `new_email` → 400; confirmation-URL log gated by
    DEBUG before the query.
32. `FRONTEND_URL` path prefix end-to-end: settings redirects built from the
    rstripped base, `CSRF_TRUSTED_ORIGINS` defaults to its origin, frontend
    `VITE_BASE_PATH` → Vite `base` + router `basename`. Documented in
    `.env.example` / `frontend/.env.example`.
33. Team member payload + `Member` type include `username`; one display-name
    rule everywhere. `shouldShowEmail()` (trimmed, case-insensitive) used by
    header, mobile menu, members list and profile. Audit log: duplicate names
    in the user filter get the email appended; a real actor with no name
    shows `#id`, never "System".
34. Admin writes a single audit row per save (create/update + any
    `active_workspace` default/reassignment, with
    `active_workspace_reason`); on change an admin may leave
    `active_workspace` empty on purpose. Warning text says "reassigned" or
    "cleared" accurately. Password-page audit runs in the same transaction.
35. `create_superuser` normalizes the email and raises `ValidationError`
    → `createsuperuser` shows a clean CommandError instead of a traceback.
36. Migration 0014 no longer depends on `auth`/`tenants`.
    `AuditLogUserSerializer.id` is non-nullable (the whole user is null when
    absent).

Kept as-is (by convention): `InviteMemberModal` reads `apiError.email` as a
string — `apiFetch` flattens DRF field arrays into strings by design
(`lib/api.ts`).

## Review 4 fixes (approved by user: "si todo")

Critical:
37. Admin `save_model` read the old email from `form.initial`, which is empty
    when `email` is read-only (plain staff) → every staff edit counted as an
    email change and verified an unconfirmed `EmailAddress`. Now read from
    the DB. Test: name-only staff edit → no `email_change`, address stays
    unverified.

High:
38. `member_delete` (tenant scope): removing an owner requires
    `can_promote_to_tenant_owner` (`owner_remove_forbidden`).
39. Hijack is support-only (user decision): identity/ownership endpoints
    reject impersonated sessions (`core.hijack`, code `hijacked_session`):
    change password, email change request/resend/confirm, 2FA
    setup/confirm/disable/regenerate, tenant 2FA policy, owner
    promote/invite/resend/remove.
40. Third-party admins: allauth EmailAddress/EmailConfirmation/
    SocialAccount/SocialToken and django-otp TOTP/Static devices re-registered
    with `SuperuserOnlyGrantMixin` (grant = superuser-only, revoke =
    operational); SocialApp/Group/Permission with `SuperuserOnlyWriteMixin`.
41. Router `basename` without trailing slash (bare `/app` works).
42. Staff may delete non-owner users (user decision): `TenantMembershipAdmin`
    allows deleting non-owner rows to staff, so the cascade passes; owners
    stay superuser-only.

Medium / Low:
43. Users created by plain staff (user decision): `StaffUserCreationForm` —
    no password (unusable), unverified email; `reset_password_view` verifies
    the address on success.
44. Forgot-password: per-inbox cap (3 / 5 min) that silently skips sending
    instead of answering 429; non-object JSON body → 400.
45. `core.mail`: bounded pool (4 workers) + `EMAIL_TIMEOUT`; synchronous with
    the locmem test backend (no per-test overrides needed).
46. System checks: `core.E001` (absolute `FRONTEND_URL`), `core.E002`
    (https in deploy, was W001), `core.W002` (`DRF_NUM_PROXIES` vs
    `TRUST_X_FORWARDED_FOR`).
47. Revoking owner invites stays allowed to staff (user decision);
    documented. Owner-invite Resend hidden from plain staff in the SPA;
    message mentions superusers.
48. Staff can't deactivate owners or themselves, nor delete themselves.
49. FE: hreflang links include `BASE_URL`; `safeNext` tolerates a
    base-prefixed `next`; audit filter collisions fall back to `#id`;
    per-member actions `aria-label`; Vite `loadEnv` from `__dirname`.
50. Docs: `backend/team/llm-api.md` (new), `docs/llm-apis.md`,
    ARCHITECTURE.md "Staff vs superuser" (hijack, grant vs revoke,
    staff-created users), backend guide rules (mixins, hijack, enumerate all
    paths + role-matrix tests), `.env.example` (`TRUST_X_FORWARDED_FOR`,
    `EMAIL_TIMEOUT`, root-level backend routes).

## Review 5 fixes (approved by user: "arreglá todo aquí mismo")

Critical:
51. allauth's HTML account UI unmounted: `accounts/allauth_urls.py` serves
    only Google OAuth + redirects for the URL names allauth reverses.
    Closes: login without 2FA (`/accounts/login/`), public signup,
    `/accounts/email/` + `/password/set/` + `/3rdparty/` from hijacked
    sessions. Self-signup closed in `BotlyaAccountAdapter`.

High:
52. SPA hijack awareness: `canPromoteToOwner` false while impersonating;
    profile hides email/password/2FA during impersonation; `apiFetch`
    localizes `hijacked_session`, `owner_remove_forbidden`,
    `protected_account`; ConfirmEmailPage shows a dedicated hijacked state.
53. `SuperuserOnlyGrantMixin.has_delete_permission`: plain staff can't
    revoke identity records owned by other staff/superusers.
54. `OTP_ADMIN_HIDE_SENSITIVE_DATA = True`.
55. `reset_password_view`: atomic; `mark_primary_email_verified` verifies
    the primary address without deleting other rows (pending email change
    survives) and is a no-op if another user holds it verified.
56. Admin 2FA: `ADMIN_REQUIRE_2FA` (default `not DEBUG`) → `OTPAdminSite`
    via `core.admin_site.configure_admin_site`; `OTPMiddleware` added.

Medium / Low:
57. `CACHES` from `CACHE_URL` (LocMem default; Redis/DB cache in prod).
58. `AdminAuditMixin` on standalone membership admins and third-party
    identity admins.
59. Team API: staff/superuser targets protected (`protected_account`).
60. Hijack guard tests for every blocked route.
61. SPA: social-login `?error=` messages, "first time? use Forgot
    password" hint, `next=/app` → `/`, absolute hreflang, zod ASCII-only
    emails (invite + change email), member/invite `aria-label`s, display
    name in the remove dialog, merged JSDoc, router comment, `PersonName`
    requires `email`.
62. Admin: owner-check cached per request, no-op saves not audited,
    bulk-delete prefetch, `_can_access_workspace` skips dead workspaces.
63. Docs: ARCHITECTURE ("Authentication surface: SPA only"), llm-apis,
    team llm-api, `.env.example` (`CACHE_URL`, `ADMIN_REQUIRE_2FA`).

## Review 6 fixes (approved by user: fix everything; ask before skipping)

Critical:
64. Google OAuth "connect" closed: `pre_social_login` refuses any
    `process != "login"` and any social flow from a hijacked session (a
    hijacker could otherwise link their own Google account to the victim
    and keep a permanent login). The 2FA gate now runs on the user actually
    logged in (`sociallogin.user` when the SocialAccount is already linked),
    not on the owner of the Google email.

High:
65. Hijack requires staff 2FA: `HIJACK_PERMISSION_CHECK =
    core.hijack.can_hijack` (confirmed TOTP when `STAFF_REQUIRE_2FA`);
    staff must enroll 2FA at SPA login (`_user_must_setup_2fa`).
66. OAuth failures and email-less Google logins go back to the SPA
    (`on_authentication_error`, `pre_social_login`), never allauth HTML.
67. SPA: dropped the dead ASCII regexes (zod `.email()` already rejects
    non-ASCII; the backend still enforces it); "first time?" hint only on
    401 invalid credentials, as a link to /forgot-password.

Medium / Low:
68. Session revocation endpoints blocked while impersonating; identity
    dialogs not mounted during hijack (`?modal=` can't open them).
69. django-axes IP resolution derived from the proxy settings.
70. Membership admins protect platform accounts; team `Member.is_protected`
    gates Edit/Remove in the SPA; same-tenant 404 before `protected_account`.
71. Admin email change deletes Google links and ends sessions.
72. OTP admin path tested (unverified → login, verified → 200).
73. `_user_payload` re-assigns a dead/unreachable active workspace.
74. `Object.hasOwn` for URL/backend-driven keys; social error alerts get
    "Dismiss"; JSDoc placement, ProfilePage indentation, import order,
    audit timeline `title` with the actor email.
75. `create_user` and forgot-password use `normalize_email`; user deletion
    audits cascaded EmailAddress/SocialAccount/2FA rows.
76. `author_name` only for authenticated session users (null for
    anonymous / API-key callers) — safe if a public blog endpoint appears.
77. drf-spectacular schema/docs require `IsAdminUser` outside DEBUG.

Kept by decision (user agreed): membership audit rows visible in the
tenant feed (transparency about staff changes); SPA hides more owner
actions during hijack than the backend blocks (fail-safe); the redundant
`Lower(email)` + `unique=True` indexes (both prevent duplicates).

## Partial items completed (user: "arreglá todos menos la regla de email")

78. Google flow guarded at the start too (`accounts/allauth_urls.py`
    `_login_only`): `?process=connect` and hijacked sessions never reach
    Google.
79. Known backend field messages (non-ASCII email, email taken) are
    translated in `apiFetch` (`KNOWN_FIELD_MESSAGES`).
80. Audit log: actors sharing a name get the email (or `#id`) appended in
    both the filter and the timeline rows.
81. Public bylines: rule in the backend guide (no personal data in public /
    API-key payloads; add an explicit opt-in field if ever needed) — no
    speculative field without a public endpoint.
82. `email_in_use` uses `Lower()` for `EmailAddress` too.

Kept (user decision): frontend (zod) stays stricter than the backend on
fullwidth email characters.

## Final decisions (user)

83. SPA base path rule (option B): stored paths never carry the SPA base;
    the SPA prefixes raw links at render time with `spaHref` /
    `spaAbsoluteUrl` (`frontend/src/lib/spaUrl.ts`; `stripSpaBase` for
    `?next=`; router basename from `SPA_BASE`). Documented in the frontend
    guide, ARCHITECTURE.md and `frontend/.env.example`.
84. Per-inbox password-reset cap kept as is: attacker-triggered mails land
    in the victim's inbox with working links, so the victim is never locked
    out; keying by IP would re-enable mail-bombing from many IPs.

## Review 7 fixes (user: fix everything unless fixing it is wrong)

High:
85. Google email matching (regression): `can_authenticate_by_email` only
    for primary login emails; `pre_social_login` refuses email-resolved
    accounts whose `User.email` differs; `release_pending_claims` drops other
    users' unverified claims when an address gets an owner (create, invite
    accept, sync).
86. Axes client IP via `core.client_ip` (`AXES_CLIENT_IP_CALLABLE`; ipware
    isn't installed, so `AXES_IPWARE_*` was a no-op). Session list uses the
    same helper (right-most hop, no forgeable left entries).
87. Membership admins: delete override keeps the platform-account guard;
    staff can't pick other platform accounts as `user` (add or re-point);
    `_record_owner` covers SocialToken / EmailConfirmation.
88. Staff can't disable 2FA under `STAFF_REQUIRE_2FA` (+ `staff_required` in
    status; SPA hides "Disable").
89. Login 401 shows "Invalid email or password" (not "session expired":
    the generic 401 copy now applies only to DRF's not-authenticated
    message); first-time hint via `<Trans>` with a link.
90. Remove-member dialog and member action labels use `memberLabel`
    (name + email when ambiguous).

Medium / Low:
91. Deploy check `core.E003` (STAFF_REQUIRE_2FA needs ADMIN_REQUIRE_2FA).
92. Inactive users: refused before the Google 2FA gate; 2FA tokens only for
    active users.
93. Owner-invite acceptance blocked from hijacked sessions.
94. Google: unverified known emails → `social_unverified`; hijack →
    `social_hijacked` (start and callback).
95. SPA hijack: session revoke buttons and tenant require-2FA switch hidden
    / disabled; errors show the localized backend detail; pending-email
    fetch skipped; stale `?modal=` cleared (effect).
96. Error codes instead of English-string matching (`code` on email-change,
    owner 403s, pending invite, staff 2FA); `apiFetch` replaces detail and
    field messages for known codes; fallbacks mirror en.json.
97. Audit log actor labels accumulate across fetches (stable while
    filtering); `title` dropped.
98. Production cookie flags + opt-in HSTS + proxy SSL header.
99. `/me` loads the active workspace with its tenant in one query.
100. Docs: hijack list, error codes, team API codes, env examples, blank
     page outside the SPA base.

Not done (criterion: not the right fix): `_revoke_identity_links` ends the
sessions tracked by `UserSession`, not every `django_session` row. Django
has no per-user session index; finding untracked rows means decoding every
session in the table. All authenticated sessions are tracked by
`UserSessionActivityMiddleware` / the login signal, and there is no
production data predating it.

## Review 8 fixes (user: fix everything; decisions: tú, option B)

101. Spanish copy converted from voseo to **tú** (castellano); convention
     recorded in CLAUDE.md and the frontend guide.
102. **Identity records are superuser-only, revoking included (option B).**
     `SuperuserOnlyGrantMixin` removed; allauth `EmailAddress` /
     `EmailConfirmation` / `SocialAccount` / `SocialToken` and django-otp
     devices use `SuperuserOnlyWriteMixin` (staff: read-only). Staff can
     still delete regular users: `UserAdmin.get_deleted_objects` exempts the
     identity models (`_identity_models()`) that cascade with the user.
103. Removing a `TenantMembership` in the admin (delete view, bulk delete,
     or the user inline) also removes the user's workspace memberships in
     that tenant (audited, `reason: tenant_membership_removed`) and clears
     an `active_workspace` there (`tenants.memberships`).
104. Hijack guards: login, accept any invite (not only owner invites),
     cancel pending email change.
105. Session-key never rendered in the sessions admin (prefix only); plain
     staff don't see other platform accounts' sessions.
106. OTP login: axes lock → 429 `locked`; wrong code → `invalid_otp`;
     session marked OTP-verified; hijack acquire requires a verified
     session under `STAFF_REQUIRE_2FA`.
107. Stable codes: `invalid_credentials`, `required`, `locked`,
     `current_password_invalid`; FE maps them.
108. Login email uses `normalize_email` (NFKC); non-string input no 500.
109. `SECURE_SSL_REDIRECT` env (default on outside DEBUG behind the proxy);
     docs: the proxy must overwrite `X-Forwarded-Proto`. `core.E003` is a
     regular system check. Duplicate allauth settings removed.
110. `client_ip` picks `hops[-min(n, len(hops))]` like DRF.
111. `create_superuser` is atomic; EmailAddress lookups use the indexed
     column (allauth stores it lowercased); an admin editing their own email
     keeps the current session; bulk user delete prefetches identity rows.
112. Tests for all of the above, plus an integration test of the Google
     adapter with real allauth objects.

Not done (criterion): `SOCIALACCOUNT_LOGIN_ON_GET` stays as is — the login
CSRF it allows only signs a victim into their *own* account, and the Google
flow can't be exercised end to end here to validate a change.

113. Function views read the body via `core.request_data.request_body`: a
     JSON array/scalar body is treated as empty (400) instead of raising a
     500 (`api/views_auth.py`, `views_2fa.py`, `translate.py`, `viewsets.py`,
     `team/views.py`; the bulk endpoint that accepts lists is unchanged).

## Review 9 fixes (user: B for staff 2FA, re-auth and login CSRF here, fix everything)

114. **Staff first 2FA device via email (option B).** For `is_staff` or
     `is_superuser`, `/2fa/confirm/` with a valid code answers
     `202 staff_2fa_email_sent`: the device stays pending and a link
     `/2fa/activate#token=…` (30 min, bound to the device secret) is emailed.
     `POST /api/auth/2fa/activate/` confirms it and returns the recovery codes;
     the user then logs in with password + code. SPA: "check your email" step
     in `Setup2FAModal`, `ActivateTwoFactorPage`, shared `RecoveryCodesPanel`.
115. OTP / setup tokens are single-use (nonce in the cache) and travel in the
     URL fragment (`/login#otp_token=…`); `token_invalid` code.
116. Login CSRF: anonymous auth POSTs use `core.csrf.CsrfEnforced`
     (`403 csrf_failed`).
117. Email change re-auth: password if any, 2FA code if 2FA is on (axes
     lockout budget), recent login (10 min, `session["auth_time"]`) for
     accounts with neither → `reauth_required`. `ChangeEmailModal` shows the
     fields the account needs.
118. SPA email confirmation does the admin cleanup too: Google links removed,
     other sessions ended, other users' unverified claims released (shared
     `accounts.emails.revoke_identity_links`).
119. Admin: no custom actions for non-superusers in `SuperuserOnlyWriteMixin`
     (closes allauth "Mark as verified"); secrets hidden from staff
     (`key`, `token`, `token_secret`, `secret`); deleting a `UserSession`
     ends the Django session and is audited; user delete audits nested
     secret-bearing rows as counts; generated admin classes get the right
     `__module__`.
120. Staff 2FA policy covers superusers without `is_staff`
     (`staff_2fa_required()`); `_login_only` also checks POST `process`.
121. Codes: axes lockout `locked`; pending-invite 2FA `invalid_otp` /
     `locked`; `current_password_invalid` on disable / regenerate /
     change-password; invite email `email_non_ascii` / `email_invalid`.
122. SPA: `apiFetch` maps codes to i18n keys only and overwrites a field
     message only when the code is about that field; translated login
     fallback; Team page errors via `localizedErrorOr`; audit actors keyed by
     model+object; Google error toast once; staff 2FA badge without 2FA;
     `aria-describedby` on the disabled switch; dark variants; dead i18n keys
     removed; last voseo fixed; validation errors re-translate on language
     switch.
123. Docs: `backend/api/llm-api-auth.md` (auth / 2FA / email / password),
     index, ARCHITECTURE, team API, backend guide rules.
124. Axes: the SPA login passed DRF's request to `authenticate`, so
     `AxesMiddleware` never saw the lockout flag and the 5th failure answered
     401 instead of the lockout response. Now Django's request is passed.
     A dead setup token answers 400 `token_invalid` instead of a session 401.

## Review 10 fixes (user: no browser binding for staff activation; fix everything)

125. Staff activation page validates the link (`preview`) and shows when / IP
     / browser of the setup; activation needs an explicit click (mail scanners
     open links). Network errors keep the token and offer a retry. Activation
     refused if the account already has an active authenticator; at most 3
     activation emails per hour; the email shows the same setup details.
126. Setting a first password needs a recent login (`reauth_required`), so a
     stolen session can't add one and pass the email-change check.
127. Confirmation links work once (row deleted, `verified` rechecked under a
     row lock); inactive accounts refused; the unique-constraint race → 409.
128. Hijack: acquire/release keep the staff session's OTP verification and
     `auth_time` (release used to flush them); hijack logins don't stamp
     `auth_time`.
129. Session re-auth (email change, 2FA disable/regenerate, password change)
     feeds the axes budget (`api.reauth`); 5th wrong OTP at login answers the
     lockout; email change accepts recovery codes.
130. Deploy check `core.E004`: shared cache required outside DEBUG. CSRF
     failures on session endpoints carry `csrf_failed`
     (`core.exceptions.exception_handler`). Codes `setup_not_started`,
     `token_invalid`, `email_in_use` on the remaining 2FA / invite errors.
     Bulk user delete counts nested rows from the prefetch cache.
131. SPA: field-message overwrite only for real field errors; neutral "log in
     again" copy; translated errors in Setup2FAModal and the password dialog;
     sr-only description for the email step; email-change alert resets on
     retry and offers "Log out"; `history.state` preserved; contrast and
     `aria-live` fixes. Docs: `requires_otp`.

## Review 11 fixes (user: fix everything with one re-authentication rule)

132. **One re-authentication rule** (`api.reauth.step_up`) for email change,
     2FA setup/confirm from a session, 2FA disable, recovery-code
     regeneration and first password. Password accounts: the password every
     time. Passwordless accounts: a login in the last 10 minutes every time —
     a 2FA code never replaces it. Closes two takeover chains from a stolen
     session (enrol an own authenticator, or regenerate recovery codes, then
     change the email). Regeneration needs a TOTP code; the SPA dialog
     (`RegenerateCodesDialog`, react-hook-form + zod) asks for it.
133. Email change validates the address before spending a code.
134. `/setup/` capped at 5 per hour for platform accounts (it replaces the
     pending device); activation/setup caps answer `activation_limit`;
     pending-invite burn answers `setup_burned`; codes
     `two_factor_already_enabled`, `two_factor_not_enabled`,
     `tenant_2fa_required`, `member_exists`.
135. Delete audit counts use the prefetch cache or COUNT (`_count`).
136. SPA: activation retry after a lost response says 2FA is probably on;
     CSRF failures are retryable; error copy translated at render time;
     ConfirmEmailPage confirms once (StrictMode / re-render safe, needed now
     that links are single-use) and refreshes the session; the email modal
     re-validates only client errors on a language switch, keeps server
     errors, resets `needsOtp`, translates toasts.

## Review 12 fixes (user: fix everything; "sign out other sessions" stays without re-auth)

137. Activating 2FA from a session (`/confirm/`) follows the one rule: the
     password every time (or a recent login when passwordless). Closes the
     lock-out chain (stolen session enrols its own authenticator). `/setup/`
     only generates a pending secret. SPA: `useStepUp` asks for it.
138. Ownership-level changes re-authenticate too: owner invite create /
     resend, promoting / demoting / removing an owner, turning a tenant's
     2FA requirement off. SPA: `useStepUp` (password dialog, or the "log in
     again" alert for passwordless accounts).
139. Recovery-code regeneration runs in a transaction (one batch survives).
     A self-service email change notifies the old address.
140. SPA: `ReauthAlert` (message + "Log out") in every dialog that can get
     `reauth_required`; `useRetranslateErrors` shared;
     `Disable2FAModal` on react-hook-form + zod; regenerated codes shown with
     `RecoveryCodesPanel` and only closable after "I saved them";
     ConfirmEmailPage retries network errors, roles and contrast;
     "probably active" only on `token_invalid`; JSDoc order.
141. Decision: "sign out other sessions" keeps no re-authentication — it is
     the victim's way to kick an attacker out and grants nothing.
