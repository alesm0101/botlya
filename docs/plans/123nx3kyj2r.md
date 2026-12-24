# Plan: Frontend: organize the code by feature

**Task ID:** 123nx3kyj2r
**Branch:** 123nx3kyj2r/organize-frontend-by-feature
**Status:** IMPLEMENTED (single PR, the whole move at once; no pilot)

## Summary

Reorganize `frontend/src` by feature, a light, feature-first take on
Feature-Sliced Design, in one PR, with no behaviour changes. Data fetching is
out of scope: TanStack Query is task 123nx3kyj2y.

## Layout

```
src/
├── main.tsx            # Vite entry: providers + router
├── app/                # router, AuthGuard, PlaceholderPage, layout shell
│   ├── layout/         # DashboardLayout, AuthLayout, Header, Sidebar, rails, banners
│   └── stores/         # sidebar (shell-only state)
├── features/
│   ├── account/        # login, signup, forgot/reset password, confirm email,
│   │                   # activate 2FA, accept invite, profile; 2FA dialogs,
│   │                   # sessions, change email; api.ts = sessions
│   ├── team/           # TeamPage + member/invite dialogs and lists
│   ├── workspaces/     # SettingsPage, create/edit workspace, archive,
│   │                   # StaffPickTenant, hooks/useSwitchTenant
│   ├── pages/          # Pages CMS + blocks/ (block system, LinkPicker); api.ts, page-tree.ts
│   ├── services/       # services CRUD + public/ (public catalog and its api.ts)
│   └── dashboard/
├── shared/
│   ├── ui/             # shadcn primitives (components.json aliases point here)
│   ├── components/     # Breadcrumb, ReauthAlert, LanguageSwitcher, TitleSlugFields,
│   │                   # TranslationTrashSection, AuditLogSheet
│   ├── api/            # client.ts (apiFetch, errors) + clients several features use:
│   │                   # auth, workspaces, services, team, twoFactor, audit
│   ├── lib/            # permissions, user, theme, utils, cookies, spaUrl, lifecycle
│   ├── hooks/  stores/ (auth, workspace, breadcrumb)  config/ (navigation)  i18n/
└── test/               # MSW server, factories, helpers
```

Import rules (Oxlint `no-restricted-imports`, `.oxlintrc.json` overrides):
- a feature imports `@/shared/...` and its own files (relative); never
  another feature or `@/app`;
- `shared/` never imports `features/` or `app/`;
- `app/` may import anything; `test/` may import feature types.

Each override covers one folder depth and also bans the relative path that
climbs out of the feature (or out of `shared/`), so `../other-feature` is
caught as well as the alias.

## Decisions made while moving

- **API clients** stay in their feature unless another feature uses them. Then
  they go to `shared/api/`. That is why `team` is shared (account's accept-invite
  page uses it), as are `services` (the pages block link picker lists services),
  `twoFactor` (workspace settings set the tenant 2FA requirement), and `auth`
  and `workspaces` (everywhere).
- **Accept invite** belongs to `account`. It is the invitee's own flow: it
  creates or logs in an account and can enroll 2FA.
- **Navigation config** (`shared/config/navigation.ts`) is shared because
  `Breadcrumb`, which features use, reads its labels.
- **Tests follow the rule too.** Two tests that exercised a shared component
  through a feature moved:
  - `LanguageSwitcher.test.tsx` became `app/layout/AuthLayout.test.tsx`;
  - the `TranslationTrashSection` test moved to `features/pages/components/`.
- **Generic hooks and components stay in `shared/`** even when one feature uses
  them today: `useDraftField` (pages only), `useOpenCount` (account only).

## Steps

1. Move every file with `git mv` (history follows) and rewrite imports with a
   script: relative inside a feature, `@/` otherwise. Done.
2. Config:
   - `components.json` aliases point at `@/shared/...`;
   - the vitest coverage `exclude` and per-file thresholds use the new paths;
   - the Oxlint and ESLint shadcn overrides point at `src/shared/ui/**`.
3. Lint rule.
   - Check it with planted bad imports: alias and relative, feature→feature,
     feature→app, shared→feature/app, at every depth.
   - Check it against allowed imports: a relative import inside the feature or
     inside `shared/`.
4. Documentation:
   - `_frontend-guide` gets a new "Estructura por funcionalidad" section, and
     its old paths are updated;
   - `docs/ARCHITECTURE.md` gets the tree, a "Frontend structure" section, a
     decision row, and updated paths;
   - `CLAUDE.md` gets one line.
5. Validations: `test:coverage` (same coverage as before the move), tsc, lint,
   build. Restart Vite and load the dev app.

## Risks / Considerations

- Open branches that touch moved files will conflict. Rebase them after this
  merges. Git detects the renames, so the conflicts are mostly import lines.
- `pnpm dlx shadcn add` now writes into `src/shared/ui` (components.json).
- This PR doesn't change behaviour: same tests, same coverage.
