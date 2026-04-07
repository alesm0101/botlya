# Plan: Google OAuth integration for Login

**Task ID:** 86c96wmdz
**Branch:** 86c96wmdz/google-oauth
**Status:** IMPLEMENTED

## Summary

Enable Google Sign-In on the Login page using Django Allauth's headless mode for SPA compatibility. The flow: frontend redirects to Google → Google redirects back to backend callback → backend creates/links user session → redirects to frontend. No register page needed (Google auto-creates accounts).

## Steps

1. **Configure Django Allauth social account** — add `allauth.socialaccount` and `allauth.socialaccount.providers.google` to INSTALLED_APPS
2. **Add allauth URL routes** — include allauth URLs for OAuth callback handling
3. **Add Google OAuth settings** — configure in settings.py (client ID/secret from env vars)
4. **Create Google SocialApp** — data migration to seed the Google provider config
5. **Create backend OAuth flow endpoint** — `GET /api/auth/google/` redirects to Google OAuth, callback creates session and redirects to frontend
6. **Update frontend Google button** — enable button, onClick redirects to `/api/auth/google/`
7. **Handle post-login redirect** — after Google callback, redirect to frontend `/` with session active
8. **Run migrations** — allauth socialaccount tables
9. **Add tests** — OAuth flow redirect, callback handling
10. **Update .env.example** — add Google OAuth env vars

## Files to modify

### Backend
- `backend/config/settings.py` — Add socialaccount apps, Google provider config
- `backend/config/urls.py` — Add allauth URLs
- `backend/api/views_auth.py` — Add Google OAuth redirect view
- `backend/api/urls.py` — Add Google auth route
- `.env.example` — Add GOOGLE_CLIENT_ID, GOOGLE_CLIENT_SECRET
- `.env` — Add actual Google credentials

### Frontend
- `frontend/src/pages/LoginPage.tsx` — Enable Google button with redirect

## Dependencies

- None (allauth already installed, socialaccount is built-in)

## Risks / Considerations

- Google Cloud Console must have OAuth credentials configured (user's responsibility)
- Callback URL must be registered in Google Console: `http://localhost:8000/accounts/google/login/callback/`
- In production, callback URL changes to the production domain
- Account linking: if a user with the same email exists, allauth links the accounts
- No register page — Google OAuth creates accounts automatically on first login
- GOOGLE_CLIENT_ID and GOOGLE_CLIENT_SECRET stored in .env (never committed)
