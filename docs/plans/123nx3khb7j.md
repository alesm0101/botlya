# Plan: Frontend — identifying root className on every component

**Task ID:** 123nx3khb7j
**Branch:** 123nx3khb7j/component-root-identifiers
**Status:** IMPLEMENTED

## Summary

The rendered DOM is mostly anonymous Tailwind utilities (`flex w-14 flex-col ...`),
so mapping a node in Inspect Element back to the component that rendered it
means guessing or grepping. Every component in `frontend/src` (excluding the
shadcn primitives in `components/ui/`) gets a stable, component-named class on
the first DOM element it renders, prefixed with `cmp-`.

Current inventory: **~100 components in 67 `.tsx` files**, ~180 `return`
statements with JSX. Roots are NOT uniformly a `<div>`: `div` (65), `Fragment`
(17), `Dialog` (17), `li` (12), plus `Sheet`, `Popover`, `DropdownMenu`,
`Card`, `FormItem`, `Link`, and non-DOM roots (`Navigate`, `Outlet`,
`BrowserRouter`). Many components also have early returns (loading / error /
empty states). The rules below cover each shape.

## Convention

- **Name:** `cmp-` + component name in kebab-case — `WorkspaceRail` →
  `cmp-workspace-rail`, `PageEditorPage` → `cmp-page-editor-page`,
  `DesktopTenantSwitcher` → `cmp-desktop-tenant-switcher`. Local
  (non-exported) components follow the same rule.
- **Why the `cmp-` prefix:** typing `cmp-` in the Elements panel search
  (`Cmd+F`) highlights every component, `cmp-workspace` narrows by name, and
  no Tailwind utility starts with `cmp-`, so identifiers can never collide
  with (or be mistaken for) styling classes.
- **Position:** first class in `className`, before Tailwind utilities:
  `className="cmp-workspace-rail flex w-14 ..."` or
  `className={cn('cmp-workspace-rail', 'flex ...', cond && '...')}`.
- **Identifier only:** never targeted by CSS, never used as a test selector
  (tests keep using roles/labels), never used by JS (`querySelector`).
- **Class, not `data-component`:** the ticket asks for a className, and classes
  show up inline in the Elements panel's DOM tree. `data-component` was the
  alternative considered in the ticket; it's slightly clearer in intent but
  the "identifier only" rule above addresses the ambiguity.

### Placement rules by root shape

| Root rendered by the component | Where the class goes |
|---|---|
| DOM element (`div`, `li`, `nav`, `button`, `p`, `ul`, `span`…) | That element |
| Component that forwards `className` to its DOM root (`Card`, `FormItem`, `Link`, `ErrorCard`, `TabsTrigger`…) | Via its `className` prop |
| `Fragment` | First DOM element inside it. If siblings are unrelated (e.g. content + a modal), only the first one. If the Fragment is ONLY sibling portal dialogs (they open one at a time), EVERY `*Content` gets the class — otherwise the untagged dialogs are unidentifiable |
| Portal-based shadcn (`Dialog`, `Sheet`, `Popover`, `DropdownMenu`, `AlertDialog`) | The `*Content` element (`DialogContent`, `SheetContent`, …) — the part that actually appears in the DOM. The trigger is not tagged |
| `Tooltip`, `Collapsible` | The trigger/root element that renders in place |
| No DOM at all (`Navigate`, `Outlet`, `BrowserRouter`, provider-only) | Skipped — nothing to inspect |
| Multiple `return`s (loading / error / empty / main) | Every return that renders DOM gets the SAME class, so the component is identifiable in every state |

## Steps

1. **Inventory** — list every component and its return statements per file
   (scripted pass, then manual review of ambiguous roots).
2. **Apply the convention** directory by directory, one commit-sized pass per
   area to keep the diff reviewable:
   - `src/components/layout/` (Header, WorkspaceRail, Sidebar, MobileFullscreenMenu, DashboardLayout, banners…)
   - `src/components/{profile,workspace,auth,translations,forms,blocks,icons}` + `src/components/*.tsx`
   - `src/pages/` top-level pages + `src/pages/{auth,settings,public,team}`
   - `src/pages/pages/` + `src/pages/pages/components/`
   - `src/pages/services/` + `src/pages/services/components/`
   - `src/App.tsx` / `src/main.tsx` (router/providers — mostly skipped by the "no DOM" rule)
3. **Document** the convention (naming, position, placement table, "identifier
   only" rule) in `.claude/commands/_frontend-guide.md` as a new section, so
   new components follow it.
4. **Validate** — `pnpm tsc -b`, `pnpm lint`, and a manual pass in the browser
   (Inspect Element on the dashboard, pages editor, services editor, a dialog)
   to confirm classes appear and nothing changed visually.
5. **Architecture note** — add a one-line row to `docs/ARCHITECTURE.md`
   decisions table (frontend convention).

## Files to create/modify

- `frontend/src/**/*.tsx` (67 files, excluding `src/components/ui/`) — add the
  root class per the rules above. No logic changes.
- `.claude/commands/_frontend-guide.md` — new "Component root identifiers" section.
- `docs/ARCHITECTURE.md` — decisions-table row.
- `docs/plans/123nx3khb7j.md` — this plan.

## Dependencies

- None.

## Out of scope

- **Lint enforcement** (ticket's optional item). The project uses ESLint 9;
  enforcing this needs a custom local rule that resolves each component's
  root through fragments/portals/early returns — non-trivial and brittle.
  Convention + frontend-guide documentation only for now; can be split into a
  follow-up ticket if drift shows up.
- Tests: the frontend has no test runner configured (no Vitest in
  `package.json`, no test files), so no automated test accompanies this
  change. Setting that up is its own task.
- `src/components/ui/` (shadcn-generated) is not modified.

## Risks / Considerations

- **Large but mechanical diff** (~67 files). No behavior change; reviewable
  per directory.
- **Drift:** without lint enforcement, new components can skip the class. The
  frontend-guide section is the mitigation.
- **Dialogs with `className` already on `DialogContent`:** merge via `cn()` /
  string prepend, never replace existing classes.
