# Plan: security: change default Django admin URL

**Task ID:** 86c9kfzcn
**Branch:** `86c9kfzcn/move-admin-url`
**Status:** IMPLEMENTED

## Summary

Move the Django admin off the predictable `/admin/` path to a non-guessable URL to reduce automated bot/scanner traffic and brute-force attempts against admin login. Defense in depth on top of `django-axes` (5 attempts / 30 min already configured).

## Approach

Add a `DJANGO_ADMIN_URL` env var read by `config/settings.py`. Local dev keeps `admin/` (the current value, unchanged for daily ergonomics — `/admin/`, `pnpm dlx`, hijack flow, etc keep working without coordination). Production `.env` overrides with a long random value (e.g. `staff-2f7c9a1b/`). `urls.py` reads `settings.DJANGO_ADMIN_URL` instead of hard-coding `admin/`.

A small dependency: `django-hijack` redirects to `/admin/accounts/user/` after release (set via `LOGOUT_REDIRECT_URL` in settings). That literal also has to be derived from `DJANGO_ADMIN_URL` so it follows the new path.

## Steps

1. **`backend/config/settings.py`**: add a new env-driven setting near the other URL settings.
   ```python
   # Production should override with a long, random, hard-to-guess slug
   # (e.g. `staff-2f7c9a1b/`). Local dev keeps the conventional `admin/` for
   # ergonomics. The trailing slash is required.
   DJANGO_ADMIN_URL = env("DJANGO_ADMIN_URL", default="admin/")
   ```
   Update `LOGOUT_REDIRECT_URL` to derive from the same setting:
   ```python
   LOGOUT_REDIRECT_URL = f"/{DJANGO_ADMIN_URL}accounts/user/"
   ```

2. **`backend/config/urls.py`**: read `settings.DJANGO_ADMIN_URL` instead of hard-coding `admin/`.
   ```python
   from django.conf import settings
   urlpatterns = [
       path(settings.DJANGO_ADMIN_URL, admin.site.urls),
       …
   ]
   ```

3. **`.env.example`**: document the new env var with a comment explaining the prod override expectation.

4. **`backend/core/tests/test_admin.py`** is unaffected — the `factory.get("/admin/")` call stubs a request object and doesn't hit the URL router. Leave it.

5. **New test** (extends `backend/core/tests/test_admin.py` or new `test_admin_url.py`): with `DJANGO_ADMIN_URL` set to a custom value via `@override_settings`, assert that:
   - GET `/admin/` returns 404.
   - GET `/<custom-url>/` returns the admin login page (200 or redirect).
   Ensure default behavior (no env var) keeps `/admin/` working — covered by all existing tests that hit the admin via `Client()`.

6. **`docs/llm-apis.md`**: update the `Auth` line so it doesn't hardcode `/admin/`. Reword to: *"Session-based (login via the Django admin URL configured via `DJANGO_ADMIN_URL`; defaults to `/admin/` in dev)"*.

7. **`frontend/src/components/layout/HijackBanner.tsx`**: the doc comment mentions `/admin/accounts/user/` — leave the comment, it's correct for default dev. Optionally add a note that the path follows `DJANGO_ADMIN_URL`.

8. **`docs/ARCHITECTURE.md`**: brief note in the Decisions table about the configurable admin URL.

## Files to create/modify

**Modified:**
- `backend/config/settings.py` — new `DJANGO_ADMIN_URL` setting + derived `LOGOUT_REDIRECT_URL`.
- `backend/config/urls.py` — use the setting.
- `.env.example` — document the env var.
- `docs/llm-apis.md` — drop the hardcoded `/admin/`.
- `docs/ARCHITECTURE.md` — decision row.
- `docs/plans/86c9kfzcn.md` — this file.

**New:**
- `backend/core/tests/test_admin_url.py` — verifies the URL is configurable and the default `/admin/` 404s when overridden.

## Dependencies

None.

## Risks / Considerations

- **`/admin/` 404 in prod**: anyone who bookmarked the literal `/admin/` URL (developers checking on prod) needs to know the new value. Documented in `.env` + ARCHITECTURE.md.
- **Hijack release redirect** depends on the same path. The derived `LOGOUT_REDIRECT_URL` keeps them aligned automatically.
- **Tests using `Client().get("/admin/...")`**: would break if the project ever sets `DJANGO_ADMIN_URL` in the test suite. We don't, so they keep working — but the new test uses `@override_settings` and `reverse(`admin:index`)` to be path-agnostic.
- **Trailing slash**: Django requires the path to end with `/`. The `.env` doc warns about this.
- **Not a substitute for auth**: the task explicitly notes this is defense in depth. Strong passwords + axes lockout + 2FA (separate ticket) are still the primary controls.

## Acceptance criteria

- [ ] `DJANGO_ADMIN_URL` env var read in settings, default `admin/`.
- [ ] `urls.py` uses `settings.DJANGO_ADMIN_URL`.
- [ ] `LOGOUT_REDIRECT_URL` (used by django-hijack release) derives from the same setting.
- [ ] When `DJANGO_ADMIN_URL` is set to a custom slug, `/admin/` returns 404 and the new URL works.
- [ ] `.env.example` documents the new env var.
- [ ] `docs/ARCHITECTURE.md` records the decision.
- [ ] All existing tests pass; new test `test_admin_url.py` covers the override behavior.
