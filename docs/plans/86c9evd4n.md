# Plan: Admin/UI: rename workspace (edit name + slug regenerate)

**Task ID:** 86c9evd4n
**Branch:** `86c9evd4n/rename-workspace`
**Status:** IMPLEMENTED

## Summary

**Plan C** — minimal scope: edit `name` and `slug` only from `/settings`, no new entry points elsewhere.

Promote the existing `EditWorkspaceDialog` (today: state-based, accessible only from `/settings`) to a **URL-driven shared modal**. Reachable only from the existing `/settings` Edit button. Form keeps the current dual-input shape (`name` + `slug` editable, slug regex-validated, manual control). Add a destructive `Alert` at the top of the modal for **disclosure upfront** that renaming changes public URLs; keep the existing `AlertDialog` **confirm a posteriori** that fires when the slug actually changes.

Backend stays untouched on model logic — slug is editable end-to-end today; PATCH permission `IsTenantOwnerOrWorkspaceAdmin` already covers admin-or-owner. The only backend change is in `WorkspaceSerializer`: surface duplicate-slug as a field-level error (`{"slug": "..."}`) instead of `non_field_errors`, so the modal can render it inline next to the slug input.

## Why this scope (deviation from ticket)

The ticket described a single-field auto-slug flow. We chose to keep the manual slug control because:
- The current form already exists, works, and lets power users tweak the slug independently of the name (useful for SEO migrations or reclaiming a freed slug).
- Auto-regen + collision suffix `-2` would silently change URLs in ways the user doesn't see at submit time. Manual control + the "Confirm URL change" dialog keeps the slug change explicit.
- Disclosure upfront (the new Alert) covers the missing UX bit from the ticket without removing functionality.

## Backend

Minimal change: surface the slug-collision error under the `slug` field key instead of `non_field_errors`, so the frontend modal can render it inline next to the input.

- `WorkspaceSerializer.Meta.validators = []` — disable DRF's auto `UniqueTogetherValidator` (which emits `non_field_errors`).
- `WorkspaceSerializer.validate()` — manual check that re-raises with `{"slug": "..."}`. Excludes `self.instance.pk` so PATCH'ing a workspace with its own slug is a no-op.
- Cross-tenant collisions are still allowed (uniqueness is scoped per-tenant).

Verified (no change required):
- `WorkspaceViewSet` PATCH gated by `IsTenantOwnerOrWorkspaceAdmin` (covered by `WorkspacePatchPermissionTests`).
- `Workspace.Meta.unique_together = ["tenant", "slug"]` — DB-level uniqueness still in place as a backstop.
- `_audit_update` tracks both `name` and `slug` field changes when present.

New tests in `WorkspaceSlugValidationTests`:
1. PATCH with a duplicate slug → 400 with `slug` key (and no `non_field_errors`).
2. PATCH with the workspace's own slug → 200 (no false-positive self-collision).
3. Slug shared across different tenants → 200 (per-tenant scoping holds).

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

Add to `frontend/src/i18n/locales/{en,es}.json` under the existing `settings.general` section:
- `urlWarningTitle` → disclosure-upfront Alert title
- `urlWarning` → disclosure-upfront Alert body

Reuses existing keys: `settings.general.edit*`, `nameLabel`, `slug`, `slugHint`, `slugInvalid`, `slugConfirmTitle`, `slugConfirmDescription`, `slugConfirmAction`, `toasts.saved`, `toasts.error`. No rail entry / dropdown action — so no `editAction` key needed.

## Files to create / modify

**New:**
- `docs/plans/86c9evd4n.md` (this file)
- `frontend/src/components/workspace/EditWorkspaceModal.tsx`

**Modified:**
- `frontend/src/components/layout/DashboardLayout.tsx` — mount the modal
- `frontend/src/pages/settings/SettingsPage.tsx` — delete inline dialog, route Edit button to URL modal
- `frontend/src/lib/workspaces.ts` — add `slug` to `updateWorkspace` payload type
- `frontend/src/i18n/locales/en.json`, `es.json` — `urlWarningTitle`, `urlWarning`
- `backend/api/serializers.py` — surface duplicate-slug under `slug` field key
- `backend/api/tests/test_workspaces_api.py` — `WorkspaceSlugValidationTests` (3 tests)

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
- [ ] PATCH duplicate-slug → 400 with `slug` field key, surfaces inline next to the slug input (covered by `WorkspaceSlugValidationTests`).
- [ ] Editor / viewer roles: opening `?modal=edit-workspace&modal_id=…` directly via URL respects the gate (modal returns null) — defense-in-depth on top of the backend 403.
- [ ] Full backend test suite passes (existing tests + 3 new in `WorkspaceSlugValidationTests`).
