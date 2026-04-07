# Plan: Forgot/Reset password flow

**Task ID:** 86c96xevc
**Branch:** 86c96xevc/forgot-password
**Status:** IMPLEMENTED

## Summary

Implement forgot/reset password flow with two new frontend pages and two backend endpoints. Uses Django's built-in password reset token system. Email sent via console backend in dev. All pages use AuthLayout and i18n. Only visible when not logged in.

## Steps

1. **Add backend endpoints**:
   - `POST /api/auth/forgot-password/` — accepts email, generates reset token, sends email with link to frontend `/reset-password?uid=xx&token=xx`
   - `POST /api/auth/reset-password/` — accepts uid, token, new_password, validates and sets new password
   - Rate limit forgot-password (3 requests per 5 min per IP)
2. **Configure email backend** — console backend for dev in settings.py
3. **Create ForgotPasswordPage** — AuthLayout, "← Back" link, email input, "Send reset link" button, success state
4. **Create ResetPasswordPage** — AuthLayout, new password + confirm with eye toggle, "Reset password" button, success/error states
5. **Add routes** — `/forgot-password`, `/reset-password` in router (with redirect to / if logged in)
6. **Update LoginPage** — make "Forgot password?" a link to `/forgot-password`
7. **Add i18n translations** — en/es for both pages
8. **Add backend tests** — forgot-password and reset-password endpoints
9. **Update plan and docs**

## Files to create/modify

### Backend
- `backend/api/views_auth.py` — Add forgot_password_view, reset_password_view
- `backend/api/urls.py` — Add routes
- `backend/api/tests/test_auth_api.py` — Add tests
- `backend/config/settings.py` — Add EMAIL_BACKEND for dev

### Frontend
- `frontend/src/pages/ForgotPasswordPage.tsx` (new)
- `frontend/src/pages/ResetPasswordPage.tsx` (new)
- `frontend/src/router.tsx` — Add routes
- `frontend/src/pages/LoginPage.tsx` — Link "Forgot password?" to /forgot-password
- `frontend/src/i18n/locales/en.json` — Add translations
- `frontend/src/i18n/locales/es.json` — Add translations

## Dependencies

- None

## Risks / Considerations

- Django's PasswordResetTokenGenerator handles token generation and validation securely
- Tokens expire after settings.PASSWORD_RESET_TIMEOUT (default 3 days)
- Console email backend in dev — emails print to Django logs
- Rate limiting on forgot-password to prevent email bombing
- Frontend URL format: `/reset-password?uid=<uidb64>&token=<token>`
