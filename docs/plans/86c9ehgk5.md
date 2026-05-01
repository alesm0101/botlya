# Plan: Restrict Google social signup to invited users only

**Task ID:** 86c9ehgk5
**Branch:** `86c9ehgk5/google-signup-invitation-only`
**Status:** IMPLEMENTED

## Summary

Block Allauth from auto-creating User rows for unknown emails landing via Google OAuth. The existing `BotlyaSocialAccountAdapter` (in `accounts/adapter.py`) gets two new hooks:

- `is_open_for_signup` — returns True only when a User with that email already exists. Belt-and-suspenders + clean Allauth template rendering.
- `pre_social_login` — when the email is unknown, raise `ImmediateHttpResponse(redirect("<frontend>/login?error=not_invited"))` so the user is bounced back to the SPA login with a friendly error, instead of seeing Allauth's default plain HTML "Signup closed" page.

`SOCIALACCOUNT_AUTO_SIGNUP=False` is set as a second guard. The frontend `LoginPage` reads `?error=not_invited` and renders a toast.

The "pending Invite" branch is left ready as a comment for ticket `86c9dh1wt` (team management) — when it lands, one line uncomments and the gate also opens for invitees.

## Steps

### 1. Backend adapter — `backend/accounts/adapter.py`

Extend `BotlyaSocialAccountAdapter`:

```python
from django.conf import settings
from django.shortcuts import redirect
from urllib.parse import urljoin
from allauth.exceptions import ImmediateHttpResponse
from allauth.socialaccount.adapter import DefaultSocialAccountAdapter
from accounts.models import User


class BotlyaSocialAccountAdapter(DefaultSocialAccountAdapter):
    # ... existing populate_user / save_user kept ...

    def is_open_for_signup(self, request, sociallogin):
        """Allow new User creation only when the email matches an existing
        User (account-link path) or, in the future, a pending Invite."""
        email = (getattr(sociallogin.user, "email", "") or "").lower()
        if not email:
            return False
        if User.objects.filter(email__iexact=email).exists():
            return True
        # Future (depends on team-management ticket 86c9dh1wt):
        # from accounts.models import Invite
        # if Invite.objects.filter(email__iexact=email, status="pending").exists():
        #     return True
        return False

    def pre_social_login(self, request, sociallogin):
        """Redirect unknown-email Google logins back to the SPA login with
        ?error=not_invited so the user gets a clean message instead of
        Allauth's default 'signup closed' HTML page."""
        email = (getattr(sociallogin.user, "email", "") or "").lower()
        if not email:
            return
        if User.objects.filter(email__iexact=email).exists():
            return
        # If we get here, the visitor would otherwise become a brand-new
        # orphan user. Bounce them back to the frontend with an error code.
        login_url = urljoin(settings.FRONTEND_URL, "/login?error=not_invited")
        raise ImmediateHttpResponse(redirect(login_url))
```

### 2. Settings — `backend/config/settings.py`

- `SOCIALACCOUNT_AUTO_SIGNUP = False` (was True).
- New `FRONTEND_URL = env("FRONTEND_URL", default="http://localhost:5173")` near the other frontend-related URLs (next to `LOGIN_REDIRECT_URL` / `ACCOUNT_LOGOUT_REDIRECT_URL`). Reuse this for the redirect in the adapter.

The other 3 SOCIALACCOUNT_* keys stay as-is:
- `SOCIALACCOUNT_LOGIN_ON_GET=True`
- `SOCIALACCOUNT_EMAIL_AUTHENTICATION=True` (matches by email — needed for the existing-user path).
- `SOCIALACCOUNT_EMAIL_AUTHENTICATION_AUTO_CONNECT=True` (lets Google attach to the existing user record on first login).

### 3. Backend tests — `backend/accounts/tests/test_adapter.py` (new)

```python
from unittest.mock import MagicMock
from django.test import RequestFactory, TestCase
from accounts.adapter import BotlyaSocialAccountAdapter
from accounts.models import User


class IsOpenForSignupTests(TestCase):
    def setUp(self):
        self.adapter = BotlyaSocialAccountAdapter()

    def _social(self, email):
        sl = MagicMock()
        sl.user = MagicMock(email=email)
        return sl

    def test_unknown_email_blocked(self):
        self.assertFalse(
            self.adapter.is_open_for_signup(None, self._social("ghost@example.com")),
        )

    def test_known_email_allowed(self):
        User.objects.create_user(username="alex", email="alex@example.com", password="x")
        self.assertTrue(
            self.adapter.is_open_for_signup(None, self._social("ALEX@example.com")),
        )

    def test_empty_email_blocked(self):
        self.assertFalse(self.adapter.is_open_for_signup(None, self._social("")))


class PreSocialLoginTests(TestCase):
    def setUp(self):
        self.adapter = BotlyaSocialAccountAdapter()
        self.factory = RequestFactory()

    def test_unknown_email_redirects_to_login_with_error(self):
        from allauth.exceptions import ImmediateHttpResponse
        request = self.factory.get("/")
        sl = MagicMock()
        sl.user = MagicMock(email="ghost@example.com")
        with self.assertRaises(ImmediateHttpResponse) as ctx:
            self.adapter.pre_social_login(request, sl)
        response = ctx.exception.response
        self.assertEqual(response.status_code, 302)
        self.assertIn("error=not_invited", response.url)

    def test_known_email_passes_through(self):
        User.objects.create_user(username="alex", email="alex@example.com", password="x")
        request = self.factory.get("/")
        sl = MagicMock()
        sl.user = MagicMock(email="alex@example.com")
        # Should not raise.
        self.adapter.pre_social_login(request, sl)
```

### 4. Frontend — `frontend/src/pages/LoginPage.tsx`

Add `useSearchParams` to read `?error=not_invited`. When detected:
- Show an inline `<Alert>` (already imported) with the i18n message.
- Optionally clean the URL after first read so a subsequent successful login doesn't keep the param.

Pseudocode:

```tsx
const [searchParams, setSearchParams] = useSearchParams()
const [errorCode, setErrorCode] = useState<string | null>(searchParams.get('error'))

useEffect(() => {
  if (searchParams.get('error')) {
    // strip from URL; keep the local errorCode for rendering
    const next = new URLSearchParams(searchParams)
    next.delete('error')
    setSearchParams(next, { replace: true })
  }
}, [])

// In JSX:
{errorCode === 'not_invited' && (
  <Alert variant="destructive">
    <AlertDescription>
      {t('auth.login.notInvited', {
        defaultValue: 'This email is not invited. Contact your administrator to request access.',
      })}
    </AlertDescription>
  </Alert>
)}
```

### 5. i18n keys

`auth.login.notInvited` in en.json and es.json:
- EN: "This email is not invited. Contact your administrator to request access."
- ES: "Este email no está invitado. Contactá al administrador para pedir acceso."

### 6. Docs

- `docs/ARCHITECTURE.md` — append a decision row: *"Google login is invitation-only; no auto-signup."*
- `.claude/commands/_backend-guide.md` — short note about the adapter convention (non-blocking; we can skip if it bloats the guide).

## Files to create/modify

**New:**
- `backend/accounts/tests/test_adapter.py`
- `docs/plans/86c9ehgk5.md`

**Modified:**
- `backend/accounts/adapter.py` — add `is_open_for_signup` + `pre_social_login`.
- `backend/config/settings.py` — `SOCIALACCOUNT_AUTO_SIGNUP=False` + new `FRONTEND_URL` setting.
- `backend/tenants/llm-api.md` — note about the social signup gate (small).
- `docs/ARCHITECTURE.md` — decision row.
- `frontend/src/pages/LoginPage.tsx` — handle `?error=not_invited`.
- `frontend/src/i18n/locales/{en,es}.json` — `auth.login.notInvited`.

## Dependencies

None. `allauth.exceptions.ImmediateHttpResponse` already available (allauth is installed).

## Risks / Considerations

- **Existing tests for social login**: I haven't found any end-to-end social tests in the codebase. The unit tests on the adapter cover what we need. If integration tests existed, they'd need User.objects.create_user beforehand to avoid the new gate.
- **Production redirect URL**: `FRONTEND_URL` env var must be set in prod; default `http://localhost:5173` is dev-only. Document in `.env.example`.
- **Email matching is case-insensitive**: I use `email__iexact` AND lowercase the comparison value to be safe. Allauth's `SOCIALACCOUNT_EMAIL_AUTHENTICATION_AUTO_CONNECT=True` already does this internally for the connect path.
- **Race condition** (same as ticket): if an admin sends an invite while a user is mid-flow, the new User won't be created. Acceptable; user retries.
- **Backwards compat for the team-mgmt ticket 86c9dh1wt**: adapter has a commented-out Invite check ready to uncomment.
- **Allauth template**: when `is_open_for_signup` returns False AND `pre_social_login` doesn't raise (shouldn't happen given the same condition), Allauth would render `socialaccount/signup_closed.html`. We're not overriding the template; the `pre_social_login` raise short-circuits before that point.

## Acceptance criteria

- [ ] `SOCIALACCOUNT_AUTO_SIGNUP = False` in settings.
- [ ] Unknown-email Google login → no User row created → user redirected to `/login?error=not_invited` with toast.
- [ ] Known-email Google login → SocialAccount linked / login successful, no new User created.
- [ ] Adapter unit tests cover both paths + empty email.
- [ ] Frontend shows the friendly error.
- [ ] ARCHITECTURE.md updated.
