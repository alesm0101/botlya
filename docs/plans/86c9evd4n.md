# Plan: Admin/UI: rename workspace (edit name + slug regenerate)

**Task ID:** 86c9evd4n
**Branch:** `86c9evd4n/rename-workspace`
**Status:** IMPLEMENTED

## Summary

Promote the existing `EditWorkspaceDialog` (today: state-based, accessible only from `/settings`) to a **URL-driven shared modal** that's reachable from both the WorkspaceRail (any workspace, gated by role) and the existing `/settings` Edit button. Form keeps the current dual-input shape (`name` + `slug` editable, slug regex-validated, manual control). Add a destructive `Alert` at the top of the modal for **disclosure upfront** that renaming changes public URLs; keep the existing `AlertDialog` **confirm a posteriori** that fires when the slug actually changes.

Backend stays mostly untouched — slug is editable end-to-end today; uniqueness on `(tenant, slug)` already returns 400 on collision; PATCH permission `IsTenantOwnerOrWorkspaceAdmin` already covers admin-or-owner. No new model logic needed.

## Why this scope (deviation from ticket)

The ticket described a single-field auto-slug flow. We chose to keep the manual slug control because:
- The current form already exists, works, and lets power users tweak the slug independently of the name (useful for SEO migrations or reclaiming a freed slug).
- Auto-regen + collision suffix `-2` would silently change URLs in ways the user doesn't see at submit time. Manual control + the "Confirm URL change" dialog keeps the slug change explicit.
- Disclosure upfront (the new Alert) covers the missing UX bit from the ticket without removing functionality.

## Backend

**No changes.** Verify-and-document only:

- `WorkspaceViewSet` PATCH already gated by `IsTenantOwnerOrWorkspaceAdmin` (covered by `WorkspacePatchPermissionTests`).
- `WorkspaceSerializer` exposes `name` and `slug` as writable.
- `Workspace.Meta.unique_together = ["tenant", "slug"]` → DB-level uniqueness, surfaces as 400 from DRF.
- `_audit_update` (existing) tracks both `name` and `slug` field changes when present.

Optional extra test (cheap insurance, recommended): assert that PATCH'ing a duplicate slug returns 400 with a per-field error key. Already implicit via the unique constraint, but no test pins it today.

## Frontend

### New shared component: `frontend/src/components/workspace/EditWorkspaceModal.tsx`

URL-driven via `useUrlModal('edit-workspace')` with `modal_id=<workspace-uuid>`. Reads the target workspace from the workspace store using `modal_id`. Mounted once in `DashboardLayout` (next to `CreateWorkspaceDialog`) so any URL navigation opens it.

Form: **`react-hook-form` + `zod`** (replaces the 5 manual `useState`s):

```ts
const schema = z.object({
  name: z.string().trim().min(1).max(255),
  slug: z.string().regex(/^[a-z0-9-]+$/).max(255),
})
```

UI structure (top → bottom):
1. **Destructive `<Alert>` (disclosure upfront, always visible):**
   *"Renaming this workspace can change its public URL slug. All previously-shared links stop working until updated manually."*
2. **`Name`** input (i18n label, max 255).
3. **`Slug`** input (i18n label, lowercase letters/numbers/hyphens, max 255, lowercase-on-input).
4. **Cancel / Save** buttons.

Save flow (kept from current dialog, ported to react-hook-form):
- If slug **changed** → open the existing `AlertDialog` with the path diff (`/p/.../old-slug/... → /p/.../new-slug/...`). User clicks "Change URL and save" → PATCH.
- If slug unchanged → PATCH directly.
- Success: toast `workspaces.editName.success`, refresh store via `fetchWorkspaces()`, close modal (`closeModal()` clears `?modal=` from URL).
- 400 with `slug` / `name` field error → render inline below the field.
- 403 → toast (`apiFetch` already localizes the generic 403).

### `SettingsPage` rewrite

- **Delete** the inline `EditWorkspaceDialog` function (~165 lines, lines ~500-665) and its associated state.
- The existing "Edit" button in the workspace-identity card opens the URL modal: `useUrlModal('edit-workspace').openModal({ modalId: workspace.id })`.
- Result: `SettingsPage.tsx` shrinks; the rename flow lives in one place.

### `DashboardLayout`

Mount `<EditWorkspaceModal />` once next to `<CreateWorkspaceDialog />`. Both are URL-driven, both must exist at the layout level so any in-app navigation can open them.

### i18n

Add to `frontend/src/i18n/locales/{en,es}.json` under a new `workspaces.editName` section:
- `title` → "Edit workspace"
- `description` → existing `settings.general.editHint` copy ("Name is shown across the app. Slug is part of public URLs.")
- `urlWarning` → **new** disclosure-upfront Alert body
- `nameLabel`, `slugLabel`, `slugHint`, `slugInvalid`, `save`, `cancel`, `success`, `editAction` (rail menu item)
- Confirm dialog reuses existing keys: `settings.general.slugConfirmTitle`, `slugConfirmDescription`, `slugConfirmAction`.

## Files to create / modify

**New:**
- `docs/plans/86c9evd4n.md` (this file)
- `frontend/src/components/workspace/EditWorkspaceModal.tsx`

**Modified:**
- `frontend/src/components/layout/DashboardLayout.tsx` — mount the modal
- `frontend/src/pages/settings/SettingsPage.tsx` — delete inline dialog, route Edit button to URL modal
- `frontend/src/i18n/locales/en.json`, `es.json` — new keys

**No backend changes.**

## Dependencies

None. All shadcn primitives already available.

## Risks / Considerations

- **Public URLs break on slug change**: by design. Disclosure upfront (Alert) + confirm a posteriori (AlertDialog) cover the disclosure requirement. Slug aliases are out of scope.
- **Manual slug edit kept**: power users can still rename without changing the URL by leaving the slug as-is, or migrate the slug independently. Confirmed acceptable trade-off vs the ticket's auto-regen suggestion.
- **State-based dialog removal**: any other site that imported `EditWorkspaceDialog` would break — verified via grep that the only caller is `SettingsPage` itself.
- **Modal mounted at the layout**: the `useUrlModal` `modalId` is read inside the modal; if the workspace store hasn't loaded yet, the modal renders a skeleton or returns null until `workspaces` is populated. Already a pattern in `CreateWorkspaceDialog`.

## Acceptance criteria

- [ ] `/settings` "Edit" button opens the URL modal (no inline dialog left in `SettingsPage.tsx`); URL gains `?modal=edit-workspace&modal_id=<uuid>`.
- [ ] Modal shows the destructive `Alert` upfront, always visible while open.
- [ ] Form validates via zod (name 1..255, slug regex), submit disabled when invalid or unchanged.
- [ ] Slug change triggers the existing confirm `AlertDialog` with old/new path preview before persisting.
- [ ] PATCH success → toast + workspace store refresh + URL clears `?modal=`.
- [ ] PATCH duplicate-slug → 400 surfaces inline next to the slug input.
- [ ] Editor / viewer roles: opening `?modal=edit-workspace&modal_id=…` directly via URL respects the gate (modal returns null) — defense-in-depth on top of the backend 403.
- [ ] Existing tests pass; no backend test changes required.
