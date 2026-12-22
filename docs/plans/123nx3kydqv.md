# Plan: Login page ES/EN language switcher

**Task ID:** 123nx3kydqv
**Branch:** 123nx3kydqv/login-language-switcher
**Status:** IMPLEMENTED

## Summary

The SPA picks its language from the saved `ui_locale`, else `navigator.language`. A Spanish speaker whose browser is in English (seen in production) got the login page in English and couldn't switch before logging in. Since PR #77, that first-login language is also saved to the account and used for emails, so the choice needs to be available before login.

## Steps
1. `i18n/index.ts`:
   - `UI_LANGUAGES` (es, en, native labels): the single list of shipped UI languages, matching the backend's `LANGUAGES`.
   - `setUiLanguage(code)`: changes the language and stores `localStorage.ui_locale`.
   - Detection ignores an unsupported stored value (e.g. `fr` saved by the old profile list).
2. `components/auth/LanguageSwitcher.tsx`: a compact shadcn `Select` with the Lucide `Languages` icon. Base UI `items` makes the trigger show "Español", not the raw value.
3. Placement:
   - `AuthLayout` (login with its OTP and forced-setup steps, signup, forgot and reset password), next to the logo.
   - Top-right corner of the standalone public pages: accept invite (all four states), 2FA activation and email confirmation.
4. Profile: the "Interface language" selector offered pt/fr/de/it, which have no translations. Since PR #77 the backend rejects them (`400 invalid_locale`). It now uses `UI_LANGUAGES` and `setUiLanguage`, and shows the label.
5. Test: `components/auth/LanguageSwitcher.test.tsx` checks that switching to Spanish changes the page, is remembered in localStorage, and that only es/en are offered.

## Considerations
- Logged out, nothing is sent to the API. On login, an account without a saved language adopts the chosen one (existing first-login logic in `stores/auth.ts`). An account with a saved language keeps its own.
