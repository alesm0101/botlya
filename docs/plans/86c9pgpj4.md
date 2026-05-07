# Plan: User.public_id (customer number) field

**Task ID:** 86c9pgpj4
**Branch:** `86c9pgpj4/user-public-id`
**Status:** IMPLEMENTED

## Summary

Add a stable, public-facing identifier on `User` — `public_id` — that is shown in `/profile` ("Customer number") and can be safely shared with support, embedded in invoices, or used as a foreign key against future external integrations. The internal UUID stays internal; `public_id` is the public-safe alternative.

Generation: prefix `BTL-` + 6 chars from a confusable-free alphabet (`ABCDEFGHJKLMNPQRSTUVWXYZ23456789`). Format: `^BTL-[A-Z2-9]{6}$`. Collision space ≈ 32^6 ≈ 10^9; loop-with-retry on the unique constraint covers the corner case.

Read-only end-to-end: `editable=False` on the model, no PATCH endpoint accepts it, the frontend renders it with a Copy button only.

## Decisions baked in (from the ticket)

- **Name**: `public_id` (generic; reusable on other models later). UI label: "Customer number" / "Número de cliente".
- **Format**: `BTL-` + 6 confusable-free chars.
- **Mutability**: write-once at create time; system-generated; no API edit path.
- **Backfill**: every existing `User` row gets a `public_id` via a `RunPython` data migration.

## Steps

### Backend

1. **Model** (`backend/accounts/models.py`):
   - Add `public_id = CharField(max_length=12, unique=True, editable=False, db_index=True, blank=True)`.
   - Helper `_generate_public_id()` at module level using `secrets.choice` over `ALPHABET`.
   - In `User.save()`: when `_state.adding` and `public_id` is empty, loop generating until `not User.objects.filter(public_id=...).exists()` (cheap since misses are O(10^-9) per try).

2. **Migration** (`backend/accounts/migrations/000X_user_public_id.py`):
   - `AddField` for `public_id`.
   - `RunPython` data migration that fills `public_id` for every existing User row using the same generator. Use the historical model (`apps.get_model("accounts", "User")`) — note: that doesn't run `save()`, so the generator must be inlined inside the migration. Reverse op is a noop.
   - Migration must be reversible.

3. **Payload** (`backend/api/views_auth.py:_user_payload`):
   - Add `"public_id": user.public_id`.
   - Update the `inline_serializer` schemas in `@extend_schema` for `login_view` and `me_view` so Swagger reflects the new field.

4. **Read-only enforcement**:
   - `me_view` PATCH only iterates `ME_EDITABLE_FIELDS` (`first_name`, `last_name`) — `public_id` is never in there, so it can't be modified through the existing PATCH path. Add an explicit test that proves a payload containing `public_id` is silently dropped.

5. **Tests** (new in `backend/accounts/tests/test_models.py`):
   - `test_public_id_generated_on_create` — every newly created User has a non-empty, format-valid `public_id`.
   - `test_public_id_is_unique` — DB-level constraint enforced.
   - `test_public_id_format` — matches `^BTL-[A-Z2-9]{6}$`.
   - `test_public_id_immutable_via_save` — setting `user.public_id = "FAKE-XXX"` and re-saving doesn't blow up (we don't enforce immutability at the model level — `editable=False` is admin-only). Document that immutability is enforced at the API boundary, not the model.
   - `test_existing_users_backfilled` — run the migration in isolation, every pre-existing User has `public_id`.
   - **NOT a test for the migration** itself (Django doesn't make that easy); instead, the test creates Users via raw `create_user()` in a transaction that ran the migration, and asserts they all have `public_id` set.

6. **Tests** (new in `backend/api/tests/test_auth_api.py`):
   - `test_me_payload_includes_public_id` — `GET /api/auth/me/` returns `public_id`.
   - `test_login_payload_includes_public_id` — `POST /api/auth/login/` returns it too.
   - `test_me_patch_ignores_public_id` — PATCH with `public_id` in the body doesn't mutate the field.

### Frontend

7. **Types** (`frontend/src/lib/auth.ts`):
   - `AuthUser`: add `public_id: string`.

8. **ProfilePage** (`frontend/src/pages/settings/ProfilePage.tsx`):
   - In the header card (next to email), or as a small "Account" row in the security card, render the customer number.
   - Read-only `Input` (or styled `<code>`) showing `user.public_id` with a "Copy" button using lucide `Copy` icon. On click → `navigator.clipboard.writeText(...)` → `toast.success(t('profile.customerNumberCopied'))`.

9. **i18n** (`frontend/src/i18n/locales/{en,es}.json`):
   - `profile.customerNumber` → "Customer number" / "Número de cliente"
   - `profile.customerNumberHint` → "Share this with support so we can identify your account quickly." / similar in es
   - `profile.customerNumberCopy` → "Copy" / "Copiar"
   - `profile.customerNumberCopied` → "Customer number copied" / "Número de cliente copiado"

### Documentation

10. **`docs/ARCHITECTURE.md`** — short addendum under the User model section documenting:
    - Three IDs: `id` (UUID, internal FK), `email` (login + identity, mutable), `public_id` (public, immutable, customer-facing).
    - When to use which.

11. **`backend/accounts/llm-api.md`** — does not exist today (auth endpoints aren't documented this way); skip unless we want to add it. If we do, that's a separate ticket.

## Files to create / modify

**Modified:**
- `backend/accounts/models.py` — `public_id` field + generator + save() hook.
- `backend/accounts/tests/test_models.py` — new tests (~5).
- `backend/api/views_auth.py` — `_user_payload` includes `public_id` + schemas updated.
- `backend/api/tests/test_auth_api.py` — new tests (~3).
- `frontend/src/lib/auth.ts` — type addition.
- `frontend/src/pages/settings/ProfilePage.tsx` — render + Copy button.
- `frontend/src/i18n/locales/en.json`, `es.json` — new keys.
- `docs/ARCHITECTURE.md` — User IDs documentation.

**New:**
- `backend/accounts/migrations/0009_user_public_id.py` — auto-generated `AddField` + manual `RunPython` for backfill.
- `docs/plans/86c9pgpj4.md` (this file).

## Dependencies

None. `secrets` is in the standard library.

## Risks / Considerations

- **Backfill at scale**: dataset is small enough today that `RunPython` looping over every User is fine. If we ever have 100K+ users, we'd need a batched approach. Not relevant now.
- **Loop on save() is technically unbounded**: if alphabet/length is misconfigured someday, save() could hang. Mitigation: cap the loop at `MAX_RETRIES = 10` and raise `RuntimeError` on overflow — visible failure beats silent infinite loop.
- **Backfill non-uniqueness**: the migration generator must check `unique=True` against the same historical model in the same migration step. If not, two backfilled rows could collide. Use the same loop-with-retry pattern inside the migration.
- **`editable=False` is not API-level enforcement**: it only hides the field from `ModelForm` / Django admin. The actual API immutability comes from `me_view` PATCH only iterating `ME_EDITABLE_FIELDS`. Document this in the model docstring so a future dev who adds a generic User serializer doesn't accidentally accept `public_id` on PATCH.
- **`db_index=True` is mostly defensive**: today no query filters by `public_id` (it's only ever returned in the user payload). The index pays off when support-tooling lookups land ("find user by BTL-A4F7B2") — preemptive but cheap.
- **No changelog of past `public_id` values**: since the field is immutable, there's no historical version to track.
- **i18n discipline**: every new key in `en.json` must also exist in `es.json` (CLAUDE.md rule).

## Acceptance criteria

- [ ] `User.public_id` field added; format validated by tests.
- [ ] Every existing `User` row backfilled with a unique `public_id` via the migration.
- [ ] `GET /api/auth/me/` and `POST /api/auth/login/` return `public_id`.
- [ ] `PATCH /api/auth/me/` ignores `public_id` in the request body.
- [ ] `/profile` renders the customer number with a Copy button (i18n complete in en + es).
- [ ] Backend test suite green; ~8 new tests.
- [ ] Frontend `pnpm tsc -b --noEmit` and `pnpm lint` green.
- [ ] `docs/ARCHITECTURE.md` documents the three-IDs model.
