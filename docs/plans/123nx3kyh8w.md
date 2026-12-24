# Plan: Frontend: raise unit/component test coverage (Vitest + RTL + MSW), auth flows first

**Task ID:** 123nx3kyh8w
**Branch:** 123nx3kyh8w/frontend-functional-tests
**Status:** IMPLEMENTED (all groups: PR 1 auth flows, PR 2 security dialogs, PR 3 editors, PR 4 permissions, stores and coverage)

## Summary

Add functional tests (what the user does and what the API receives, never
how the UI looks) following `_frontend-guide` → Tests. The task is split into
one PR per group; this PR covers the inventory and the auth flows, the
highest-risk area (sessions, 2FA, invites, open redirects).

User guidance: no tests for the sake of tests, no cosmetic/UI assertions —
only behaviour that would hurt if it regressed.

## Inventory (ranked by risk)

Existing tests (7 files): `lib/api`, `stores/auth` (UI language),
`useSwitchTenant`, `useOpenCount`, `LanguageSwitcher`, `StaffPickTenant`,
`Disable2FAModal` (reset on reopen).

1. **Auth (this PR)** — LoginPage (password, OTP step, forced 2FA setup,
   lockout / invalid credentials, `next` open-redirect guard, tokens in the
   URL fragment), AcceptInvitePage (new user, existing user → continuation
   via /login, wrong user, expired / tenant inactive / conflict, 2FA-required
   tenant with deferred user creation), AuthGuard, Forgot/ResetPassword,
   ConfirmEmail, ActivateTwoFactor, useStepUp.
2. **Profile/security dialogs** — Setup2FAModal (session path with step-up),
   Disable2FAModal, RegenerateCodesDialog, ChangeEmailModal.
3. **Editors (data loss)** — PageEditorPage, BlockEditDialog,
   ServiceEditorPage, ServiceDialog, TranslationTrashSection, `lib/page-tree`.
4. **Settings and team (permissions)** — SettingsPage, TeamPage,
   EditMemberModal, InviteMemberModal, `lib/permissions`.
5. **Stores and lib** — stores/workspace, stores/auth (login/logout/fetchUser).
6. **Coverage thresholds** — `vitest --coverage` thresholds once the
   baseline is known.

Not tested on purpose: layout, skeletons, theme, pure presentational
components, shadcn `components/ui`.

## Steps (this PR)

1. `src/pages/LoginPage.test.tsx`: password login (body, `remember`, redirect
   to `next`), invalid credentials (translated error + reset hint), lockout
   (no hint), OTP step (code sent with the otp_token, invalid code), forced
   2FA setup (setup token header, login finalized from the confirm
   response), `next` pointing off-site falls back to `/`, OTP token read
   from the URL fragment and removed from the address bar, already-logged-in
   user is redirected.
2. `src/pages/auth/AcceptInvitePage.test.tsx`: no token → invalid; new user
   accepts (token stripped from URL, payload, logged in); existing account
   while logged out → continuation id through `/login` (raw token never in
   the URL); continuation is sent instead of the token; wrong user → sign
   out and switch; 410 expired vs `tenant_inactive`; 409 conflict; password
   rejected by the backend shown on the field; 2FA-required tenant → pending
   invite setup/confirm endpoints, then logged in.
3. `src/components/auth/AuthGuard.test.tsx`: anonymous → `/login`; logged in
   → protected content.
4. Forgot/Reset password, ConfirmEmail, ActivateTwoFactor, useStepUp:
   their main path and the error path that matters.
5. Validations: tests, tsc, lint, build.

## Files to create/modify
- `frontend/src/pages/LoginPage.test.tsx` — new
- `frontend/src/pages/auth/AcceptInvitePage.test.tsx` — new
- `frontend/src/components/auth/AuthGuard.test.tsx` — new
- `frontend/src/pages/*Password*.test.tsx`, `src/pages/auth/*.test.tsx`, `src/hooks/useStepUp.test.tsx` — new
- `frontend/src/test/*` — only if a shared helper is needed (e.g. a router probe)

## Dependencies
- None.

## Risks / Considerations
- Mocked responses must copy the backend contract (`api/views_auth.py`,
  `team/views.py`): status codes and shapes are taken from there.
- A test that finds a real bug: fix the bug in the same PR only if small and
  obvious; otherwise leave the test out and report it.

## Outcome (PR 1)

Bugs the new tests found, fixed here:
- Login "first time here" hint: the `<link>` tag in `auth.login.firstTimeHint`
  is a void HTML element for Trans, so the link rendered empty and its text
  sat outside it. Renamed to `<resetLink>` in en/es/ca.
- AcceptInvitePage: `FormControl` wrapped the password's wrapper `div`, so the
  label and `aria-invalid` landed on the div instead of the input.
- Setup2FAModal: the setup effect depended on `t`, so a language switch during
  setup (the selector is on that screen) requested a new TOTP secret and
  invalidated the QR already scanned. The error text now goes through
  `useEffectEvent`.

Follow-up spotted (not in this PR): several list pages keep `t` in a fetch
callback's deps (`ServicesListPage`, `ServicesTrashPage`,
`ServiceCategoriesPage`, `PagesTrashPage`, `WorkspacesArchive`,
`AuditLogSheet`), so a language switch refetches. Harmless GETs; fix with the
same pattern when those areas get their tests.

## Outcome (PR 2: security dialogs)

Tests for Setup2FAModal from the profile (step-up before activating, codes
must be acknowledged, staff emailed-link path), Disable2FAModal,
RegenerateCodesDialog (authenticator code only) and ChangeEmailModal (2FA
code when enabled or when the backend asks for it, email taken). New helper
`captureJson` in `src/test/server.ts`. No bugs found.

Noted, not changed: Disable2FAModal sends `current_password: ''` for a
passwordless account while RegenerateCodesDialog omits it; the backend treats
both the same.
Pre-existing, not changed: the recovery-code inputs (ChangeEmailModal,
LoginPage OTP step) have `maxLength={10}` and strip separators on change, so
pasting a code with a dash or space ("ABCDE-12345") is cut to 10 characters
before stripping and fails. Typing works.

## Outcome (PR 3: editors and data loss)

Tests for BlockEditDialog (new block = block + translation, list items saved
in order with empty ones dropped, legacy gallery `images` kept, discard
guard), TranslationTrashSection (one row per locale, slug-conflict override
only after confirmation, locale conflict keeps the row, no fetch without
restore permission), ServiceDialog (create + translation then navigate,
rollback of the half-created service, only changed fields sent, confirm before
leaving `active`), PageEditorPage (slug change confirmed before PATCH, stale
translation published on save, failed save keeps the dialog and edits,
default translation not deletable, delete goes to the trash),
ServiceEditorPage (backend slug error shown) and `lib/page-tree`
(no cycles in the parent picker). Factories `makePage`, `makePageTranslation`,
`makeBlock`, `makeBlockTranslation`, `makeService`, `makeServiceTranslation`.

Bugs found and fixed:
- BlockEditDialog: if the translation request of a new block failed, Save
  again created a second block (the first stayed with no content). The
  created block is now kept and listed; a retry sends only the translation.
- BlockEditDialog: typing only in the link URL or button text and clicking
  Save did nothing (LinkPicker commits on blur, so Save was still disabled
  when clicked). LinkPicker takes `commitOnChange`, used by the dialog.
- TitleSlugFields (create page/service/category): the slug auto-filled only
  while empty, so typing a name left it at its first letter ("d"). It now
  follows the name until the user edits it.
- Backend slug errors were shown as one letter: `apiFetch` already flattens
  field errors to strings, and five call sites took `slug?.[0]`. They use
  `readApiError`, which now reads `slug`.
- Labels of the block fields and the link picker were not tied to their
  inputs (screen readers, tests).

Noted, not changed: editing an existing image/hero block with a new image
re-uploads it on retry if the translation save fails (harmless, the image
is replaced by itself).

## Outcome (PR 4: permissions, stores and coverage)

Tests for `lib/permissions` (roles, no tenant context, owners/staff, team
tabs, ownership changes never while impersonating), InviteMemberModal
(ticked workspaces and roles, at least one workspace unless owner, password
before an owner invite, email error on the field), EditMemberModal (only the
editor's admin workspaces are sent so others are kept, unticking removes,
password before an ownership change), TeamPage (actions only on members the
caller may change, workspace-scoped removal, password before removing an
owner from the tenant), SettingsPage (languages with content or the default
can't be removed, rollback when the backend refuses, delete only after typing
the name then land in another workspace, no danger zone or platform tab for a
workspace admin), the workspace store (auto-activation of the first
workspace, none for staff, stale selection dropped, failed activation, 2FA
hold) and the auth store (logout clears the workspaces, no session, login
error code).

Bugs found and fixed:
- Invite / edit member: the "tenant owner" label pointed at nothing (shadcn
  `FormControl` replaces the checkbox id), so clicking the text didn't tick it
  and screen readers didn't name the checkbox. Uses `FormLabel`.
- The role picker of each workspace row had no accessible name, and the
  "remove language" buttons had a hardcoded English one. Both use i18n keys.

Coverage: `vitest.config.ts` has thresholds: a global floor just under the
measured baseline (statements 37.9 %, branches 33.1 %, functions 35.6 %,
lines 40.1 %) and a higher bar for `lib/permissions.ts` and `lib/api.ts`.
`/_cu-fix-task` and `/_frontend-guide` now run `pnpm test:coverage`, so a PR
that lowers coverage fails its validation; raise the floor when adding tests.

