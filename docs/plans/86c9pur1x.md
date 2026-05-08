# Plan: Profile — active sessions / devices (self-only)

**Task ID:** 86c9pur1x
**Branch:** `86c9pur1x/active-sessions`
**Status:** IMPLEMENTED

## Summary

Surface the user's active login sessions in `/profile` and let them revoke any of them, individually or "all except this device". Built on a shadow model `UserSession` keyed off Django's `session_key`, populated by signal at login and updated by middleware on each authenticated request (throttled). Tenant owner / workspace admin cross-user view is **deferred** to a separate ticket; Django staff get free read-only visibility via `/admin/sessions/usersession/`.

## Decisions (locked from discussion)

| | |
|---|---|
| Tracking strategy | Option 2 — custom `UserSession` model (UA / IP / last activity) |
| App | New dedicated `user_sessions/` app (`sessions` would collide with `django.contrib.sessions`) |
| Middleware | `user_sessions/middleware.py`, registered after `AuthenticationMiddleware` |
| Activity throttle | 60s, configurable via `USER_SESSION_ACTIVITY_THROTTLE_SECONDS` setting |
| UA parser | Homemade, reusable, lives in `frontend/src/lib/userAgent.ts` |
| Hijack sessions | Filtered OUT of the user-facing list |
| Cleanup | `prune_expired_sessions` management command + scheduling deferred to ticket `86c9q4u5z` (POSTPRODUCTION) |
| Scope | Self-only in `/profile`. Django staff via `/admin/sessions/usersession/` (read-only). Cross-user for tenant owner deferred. |
| Filters in UI | None — typical user has 1–5 sessions; filtering is overkill |

## Steps

### Backend

1. **New app `sessions/`**:
   - `sessions/apps.py`, `sessions/__init__.py`, `sessions/models.py`, `sessions/admin.py`, `sessions/middleware.py`, `sessions/signals.py`, `sessions/management/commands/prune_expired_sessions.py`, `sessions/tests/`.
   - Add `"sessions"` to `INSTALLED_APPS`.

2. **Model `UserSession`** (`sessions/models.py`):
   ```python
   class UserSession(models.Model):
       id = UUIDField(primary_key=True, default=uuid.uuid4, editable=False)
       user = ForeignKey(settings.AUTH_USER_MODEL, on_delete=CASCADE, related_name="sessions")
       session_key = CharField(max_length=40, unique=True, db_index=True)
       user_agent = CharField(max_length=512, blank=True)
       ip_address = GenericIPAddressField(null=True, blank=True)
       is_hijack = BooleanField(default=False, help_text="True when created during a django-hijack acquire; filtered from /profile.")
       created_at = DateTimeField(auto_now_add=True)
       last_activity_at = DateTimeField(auto_now_add=True)  # Manually managed by middleware (auto_now would update on every save).
       class Meta:
           ordering = ["-last_activity_at"]
   ```

3. **Signals** (`sessions/signals.py`):
   - `user_logged_in` → `UserSession.objects.create(user=user, session_key=request.session.session_key, user_agent=request.META.get("HTTP_USER_AGENT", "")[:512], ip_address=_get_client_ip(request), is_hijack=_in_hijack_history(request))`.
   - `user_logged_out` → `UserSession.objects.filter(session_key=request.session.session_key).delete()`.
   - `_get_client_ip` reads `X-Forwarded-For` (first IP) then falls back to `REMOTE_ADDR`. Same util can move to `core/` later if reused.
   - `_in_hijack_history(request)` returns True when `request.session.get("hijack_history")` is non-empty (indicates this session was created by a staff impersonation acquire).

4. **Middleware** (`sessions/middleware.py`):
   ```python
   class UserSessionActivityMiddleware:
       def __init__(self, get_response):
           self.get_response = get_response
       def __call__(self, request):
           if request.user.is_authenticated and request.session.session_key:
               self._touch(request.session.session_key)
           return self.get_response(request)
       def _touch(self, session_key: str) -> None:
           # In-memory throttle so we don't UPDATE the row on every request.
           # 60s default, configurable via settings.USER_SESSION_ACTIVITY_THROTTLE_SECONDS.
           threshold = getattr(settings, "USER_SESSION_ACTIVITY_THROTTLE_SECONDS", 60)
           cached = _activity_cache.get(session_key)
           now = timezone.now()
           if cached and (now - cached).total_seconds() < threshold:
               return
           updated = UserSession.objects.filter(session_key=session_key).update(last_activity_at=now)
           if updated:
               _activity_cache[session_key] = now
   ```
   - `_activity_cache` is a module-level dict (in-process). Acceptable for single-worker dev. For multi-worker production we'd need shared cache (Redis) — documented as a follow-up if needed.
   - Register in `settings.MIDDLEWARE` AFTER `AuthenticationMiddleware` so `request.user` is resolved.

5. **Settings** (`config/settings.py`):
   - Add `USER_SESSION_ACTIVITY_THROTTLE_SECONDS = env.int("USER_SESSION_ACTIVITY_THROTTLE_SECONDS", default=60)`.

6. **Endpoints** in a new `sessions/views.py` (or extend `api/views_auth.py` — decide; new file is cleaner):
   - `GET /api/auth/me/sessions/` — list. Filters: not expired (`session_key` exists in `django_session` and not past expiry), not hijack, scoped to `request.user`. Returns `[{ id, user_agent, ip_address, last_activity_at, created_at, is_current }]`. The `is_current` flag is true for the row whose `session_key` equals `request.session.session_key`.
   - `DELETE /api/auth/me/sessions/<uuid:id>/` — revoke. Validates the row belongs to `request.user`, refuses to revoke the current session (400 — "Use logout for the current session"), deletes both the `UserSession` row AND the matching `django_session` row.
   - `POST /api/auth/me/sessions/revoke-others/` — bulk. Same logic but only deletes rows whose `session_key != request.session.session_key`. Returns `{ revoked: N }`.

7. **URL wiring** in `backend/api/urls.py`:
   ```python
   path("auth/me/sessions/", session_views.list_sessions_view),
   path("auth/me/sessions/<uuid:session_id>/", session_views.revoke_session_view),
   path("auth/me/sessions/revoke-others/", session_views.revoke_other_sessions_view),
   ```

8. **Admin** (`sessions/admin.py`):
   ```python
   @admin.register(UserSession)
   class UserSessionAdmin(admin.ModelAdmin):
       list_display = ("user", "ip_address", "user_agent_short", "is_hijack", "last_activity_at", "created_at")
       list_filter = ("is_hijack", "user__tenant")
       search_fields = ("user__email", "user__public_id", "ip_address", "session_key")
       readonly_fields = ("user", "session_key", "user_agent", "ip_address", "is_hijack", "created_at", "last_activity_at")
       def has_add_permission(self, request): return False
       def user_agent_short(self, obj): return obj.user_agent[:60]
   ```

9. **Management command** `sessions/management/commands/prune_expired_sessions.py`:
   ```python
   class Command(BaseCommand):
       def handle(self, *args, **opts):
           from django.contrib.sessions.models import Session
           valid_keys = set(Session.objects.values_list("session_key", flat=True))
           qs = UserSession.objects.exclude(session_key__in=valid_keys)
           count = qs.count()
           qs.delete()
           self.stdout.write(f"Pruned {count} orphan UserSession rows.")
   ```
   The actual cron scheduling is the post-production ticket `86c9q4u5z`.

10. **Tests** (`sessions/tests/test_views.py` + `test_signals.py` + `test_middleware.py` + `test_command.py`, ~12 tests):
    - List returns only the current user's sessions.
    - Hijack sessions are filtered from the list.
    - Expired sessions are filtered from the list (delete the underlying `django_session` row, the `UserSession` is hidden).
    - `is_current` flag is set correctly.
    - Revoke deletes both rows; subsequent request from the other "device" gets 401.
    - Revoke of the current session returns 400 with a clear message.
    - Revoke of someone else's session returns 404 (don't leak existence).
    - "Revoke others" preserves the caller's session and revokes the rest.
    - Middleware updates `last_activity_at` after the throttle window passes.
    - Middleware skips the update inside the throttle window.
    - `prune_expired_sessions` removes only orphans.
    - `user_logged_out` signal removes the row.

### Frontend

11. **UA parser** (`frontend/src/lib/userAgent.ts`, new):
    - Tiny homemade parser that returns `{ browser, os, deviceKind: 'desktop' | 'mobile' | 'tablet' }` from a UA string.
    - Regex-based, ~30 lines, no dependencies. Handles the major cases (Chrome / Firefox / Safari / Edge × Windows / macOS / Linux / Android / iOS) and falls back to "Unknown".
    - Reusable from any future place that wants to display device info.

12. **Lib helper** (`frontend/src/lib/auth.ts` or new `lib/sessions.ts`):
    - `listMySessions()` → `GET /api/auth/me/sessions/`.
    - `revokeSession(id)` → `DELETE /api/auth/me/sessions/<id>/`.
    - `revokeOtherSessions()` → `POST /api/auth/me/sessions/revoke-others/`.
    - Types: `MySession { id, user_agent, ip_address, last_activity_at, created_at, is_current }`.

13. **ProfilePage** — add a new sub-section in the Security card titled "Active sessions":
    - Renders a list of `<SessionRow>` components.
    - Each row: device icon (driven by parsed UA), `Browser on OS · IP · last seen <relative>`, badge "This device" for current OR a "Revoke" button.
    - Bulk action button "Sign out everywhere except this device" at the bottom of the section, hidden when count <= 1.
    - Confirm dialog for revoke-others (it's a multi-revoke; less destructive for per-row revoke but still needs a small confirm).
    - Error toast on failures, refresh list on success.

14. **i18n** (`frontend/src/i18n/locales/{en,es}.json`) — new keys under `profile.sessions.*`:
    - `title`, `description`, `loading`, `empty`
    - `currentBadge` — "This device" / "Este dispositivo"
    - `revokeAction`, `revokeConfirm`, `revokeSuccess`, `revokeError`
    - `revokeOthersAction`, `revokeOthersConfirm`, `revokeOthersSuccess`
    - `lastActivity` — "Last seen {{when}}" / "Última actividad {{when}}"
    - `unknownBrowser`, `unknownOS`

### Documentation

15. **`docs/ARCHITECTURE.md`** — short subsection under accounts/auth: "Session shadow table" — explains why `UserSession` duplicates `django_session`, the throttle, and the management command. Mentions the in-process activity cache caveat for multi-worker production.

## Files to create / modify

**New:**
- `backend/sessions/__init__.py`, `apps.py`, `models.py`, `admin.py`, `middleware.py`, `signals.py`, `views.py`, `urls.py` (or extend api/urls.py)
- `backend/sessions/migrations/0001_initial.py` (auto-generated)
- `backend/sessions/management/__init__.py`, `commands/__init__.py`, `commands/prune_expired_sessions.py`
- `backend/sessions/tests/__init__.py`, `test_views.py`, `test_signals.py`, `test_middleware.py`, `test_command.py`
- `frontend/src/lib/userAgent.ts`
- `frontend/src/lib/sessions.ts` (or add to lib/auth.ts)
- `docs/plans/86c9pur1x.md` (this file)

**Modified:**
- `backend/config/settings.py` — `INSTALLED_APPS`, `MIDDLEWARE`, `USER_SESSION_ACTIVITY_THROTTLE_SECONDS`.
- `backend/api/urls.py` — register the 3 endpoints.
- `frontend/src/pages/settings/ProfilePage.tsx` — Active sessions sub-section.
- `frontend/src/i18n/locales/en.json`, `es.json` — new keys.
- `docs/ARCHITECTURE.md` — short subsection.

## Dependencies

None. No new packages — homemade UA parser, in-process activity cache, Django stdlib.

## Risks / Considerations

- **Multi-worker production**: the in-process `_activity_cache` doesn't share across workers. Worst case: each worker writes once per 60s window per session — still tolerable load. If we later move to Redis cache it's a one-line change. Documented in ARCHITECTURE.
- **`is_hijack` detection**: `request.session.get("hijack_history")` is set by django-hijack when the staff acquires another user's session. Reading it at `user_logged_in` time tells us whether THIS session row is impersonation. We filter those from the user-facing list so the staff doesn't accidentally appear as a foreign device.
- **IP behind a proxy**: `_get_client_ip` reads `X-Forwarded-For` first IP. If your prod is behind nginx / Cloudflare you need to trust the header — Django's `SECURE_PROXY_SSL_HEADER` family doesn't cover this. We'll add a setting `TRUST_X_FORWARDED_FOR = True/False` defaulting to True for dev (where docker compose does set it). Document.
- **UA parser accuracy**: homemade regex handles ~95% of real-world UAs. Edge cases (custom apps, headless browsers) fall back to "Unknown" — acceptable, the user still sees the IP and last-activity to identify the session.
- **Existing sessions**: any session created BEFORE this PR ships has no `UserSession` row. The list will be empty for those users until they log in again. Acceptable for v1 since this is greenfield. Alternative: a one-time migration that creates rows for currently-active `django_session` entries with empty UA/IP. Not worth the complexity.
- **Revoke of current session**: returns 400 with "use logout instead" — the user can still revoke via the regular logout flow. Avoids the weird "you revoked yourself out of this page" UX.
- **Audit log**: revoke actions don't currently write to `AuditLog`. Future enhancement; for v1 the deletion is silent.

## Acceptance criteria

- [ ] All locked decisions (table at the top) reflected in the implementation.
- [ ] `GET /api/auth/me/sessions/` returns the user's non-hijack, non-expired sessions with `is_current` flag.
- [ ] `DELETE /api/auth/me/sessions/<id>/` revokes a specific session; the matching `django_session` row is also deleted; the other "device" gets 401 on its next request.
- [ ] `POST /api/auth/me/sessions/revoke-others/` preserves the caller's session and revokes the rest.
- [ ] The current session can't be revoked via the per-id endpoint (400).
- [ ] Middleware throttles `last_activity_at` writes to once per 60s (configurable).
- [ ] Hijack sessions are filtered from `/profile` but visible in `/admin`.
- [ ] `/profile` Security card shows the new "Active sessions" sub-section with i18n complete in en + es.
- [ ] Backend test suite green (~12 new tests).
- [ ] Frontend `pnpm tsc -b --noEmit` and `pnpm lint` green.
- [ ] `prune_expired_sessions` management command works (covered by test); scheduling is in ticket `86c9q4u5z`.
