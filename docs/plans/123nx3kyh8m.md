# Plan: Add Oxlint to the frontend alongside ESLint

**Task ID:** 123nx3kyh8m
**Branch:** 123nx3kyh8m/oxlint
**Status:** IMPLEMENTED

## Summary

Add Oxlint (the Oxc linter) to the frontend next to ESLint. Oxlint brings two
checks the current ESLint setup lacks: type-aware TypeScript rules (through
`oxlint-tsgolint`) and accessibility rules (`jsx-a11y`). ESLint stays, as the
owner of the React rules (`react-hooks`, `react-refresh`). `pnpm lint` runs
both, so the `/_cu-fix-task` validation step does not change.

## Findings from the dry run (current code)

- `@oxlint/migrate` maps 92 of the 98 ESLint rules; the 6 it skips are
  superseded by strict mode or deprecated upstream.
- Oxlint's own React-hooks rules (React Compiler based) flag 19 errors that
  `eslint-plugin-react-hooks` 7.0.1 does not (15 `set-state-in-effect`,
  e.g. `useEffect(() => { void refresh() }, [refresh])`). Running both
  versions of these rules would mean two diverging opinions on the same
  code, so React rules stay in ESLint only.
- Type-aware + a11y rules on the current code: 29 `no-floating-promises`,
  14 `no-unnecessary-type-assertion`, 3 `no-base-to-string`,
  1 `no-unsafe-argument`, 1 `require-await`, 14 `jsx-a11y` (9
  `prefer-tag-over-role`, 2 `control-has-associated-label`, 1 each of
  `no-noninteractive-tabindex`, `no-autofocus`, `label-has-associated-control`).
- `no-misused-promises` flags 109 async `onClick`/`onSubmit` handlers;
  with `checksVoidReturn.attributes: false` (the usual React setting) it
  flags none.
- Type-aware linting rejects `baseUrl` in tsconfig (also deprecated in
  TypeScript 6, hence the `ignoreDeprecations: "6.0"`). The `@/*` paths
  resolve without it; `tsc -b --noEmit` passes after removing it.

## Steps

1. Dev dependencies (pinned, older than the 14-day `minimumReleaseAge`):
   `oxlint` 1.97.0, `oxlint-tsgolint` 7.0.2009, `eslint-plugin-oxlint` 1.97.0.
2. `frontend/tsconfig.json`, `frontend/tsconfig.app.json`: remove `baseUrl`
   and `ignoreDeprecations`.
3. `frontend/.oxlintrc.json` (hand-written, not the migrated copy):
   - plugins `eslint`, `typescript`, `jsx-a11y`, `oxc`; no `react` plugin;
   - category `correctness` as `error`;
   - type-aware rules as `error`: `no-floating-promises`,
     `no-misused-promises` (`checksVoidReturn.attributes: false`),
     `await-thenable`, `no-unnecessary-type-assertion`, `no-base-to-string`,
     `no-unsafe-argument`, `require-await`, `restrict-template-expressions`;
   - `jsx-a11y` rules as `error`;
   - `options.typeAware: true`; ignore `dist`, `coverage`;
   - override for `src/components/ui/**` (shadcn primitives) only if they
     trip a rule they break by design.
4. `frontend/eslint.config.js`: append
   `oxlint.buildFromOxlintConfigFile('./.oxlintrc.json')` so ESLint skips
   every rule Oxlint already runs.
5. `frontend/package.json`: `"lint": "oxlint && eslint ."`.
6. Fix the findings in `src/`:
   - floating promises: `void` for fire-and-forget calls whose errors are
     already handled inside (stores, `i18n.changeLanguage`); `.catch` where
     a rejection would otherwise go unnoticed;
   - remove unnecessary type assertions;
   - a11y: native elements instead of `role=` where the role maps to a tag,
     labels for the unlabeled controls, drop the stray `tabIndex`/`autoFocus`
     unless the dialog needs it (then a scoped disable with a reason).
   No behaviour changes; existing tests must keep passing.
7. Fix the 6 real React anti-patterns Oxlint's React Compiler rules found
   (the rules themselves stay off):
   - `PagesTreeSidebar.tsx`: setState inside `useMemo` -> adjust state
     during render (or an effect) without `useMemo`;
   - `TranslationTrashSection.tsx`: `loadRef.current = load` during render
     -> `useEffectEvent` (React 19.2);
   - `Setup2FAModal`, `Disable2FAModal`, `RegenerateCodesDialog`,
     `ChangeEmailModal`: reset form/state in the open/close handler (or a
     `key` remount) instead of a `useEffect` on `open`.
   Fetch-on-mount effects (`void refetch()`, ~10) stay: standard pattern
   without a data library. `useStepUp` (react-hook-form `form` taken for a
   ref) and `EditWorkspaceModal` (`incompatible-library`) are false
   positives.
8. Docs: `CLAUDE.md` frontend stack (OXC → Oxlint with what it covers),
   `_frontend-guide` lint note if it has one, `docs/ARCHITECTURE.md` row for
   the linting setup.

## Files to create/modify

- `frontend/.oxlintrc.json` — new Oxlint config
- `frontend/eslint.config.js` — disable rules Oxlint covers
- `frontend/package.json`, `frontend/pnpm-lock.yaml` — deps + lint script
- `frontend/tsconfig.json`, `frontend/tsconfig.app.json` — drop `baseUrl`
- `frontend/src/**` — ~62 lint fixes, no behaviour change
- `CLAUDE.md`, `docs/ARCHITECTURE.md`, `.claude/skills/_frontend-guide/SKILL.md` — docs

## Dependencies

- `oxlint` 1.97.0, `oxlint-tsgolint` 7.0.2009, `eslint-plugin-oxlint` 1.97.0 (dev)

## Risks / Considerations

- Tooling only: no new feature, so no new tests; the existing suite plus
  `tsc` guard the source fixes.
- `oxlint-tsgolint` uses the TypeScript 7 (Go) checker; if it disagrees
  with `tsc` 6.0.2 on some file, `tsc -b` stays the source of truth.
- The newest releases (oxlint 1.99, tsgolint 7.1) are blocked by the
  14-day release-age policy; Dependabot will bump them later.
- Oxlint's React Compiler rules stay off; turning them on (and dropping
  `eslint-plugin-react-hooks`) is a later decision.
