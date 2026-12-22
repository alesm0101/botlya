# Plan: Localize transactional emails to the recipient's ui_locale

**Task ID:** 123nx3kydn3
**Branch:** 123nx3kydn3/localized-emails
**Status:** IMPLEMENTED

## Summary

Every transactional email was English with hardcoded strings, even for users who use the SPA in Spanish. In production, a Spanish user got the 2FA activation email in English. This change renders every email in the recipient's language with the SPA's rule: saved `ui_locale`, else the browser's first language, else English.

## Steps
1. `config/settings.py`: `LANGUAGES = [en, es]`, `LOCALE_PATHS = [BASE_DIR / "locale"]`. No `LocaleMiddleware`: the API stays English.
2. `core/mail.py`:
   - `email_language(user=None, request=None)`: `user.ui_locale` normalized to a supported base language, else the first `Accept-Language` entry (the SPA reads `navigator.language`), else `en`.
   - `render_email(name, context, language)`: renders `templates/emails/<name>_subject.txt` / `_message.txt` under `translation.override`. It renders in the request thread, because the send may run on the mail pool.
3. Templates in `templates/emails/`: `twofa_activation`, `password_reset`, `email_changed` (`by_admin` flag). The bodies are unchanged, except that the reset email gains an "if you didn't ask, ignore it" line.
4. Call sites:
   - 2FA activation and password reset: the user's language, else the requester's browser (the requester is the owner).
   - Email-changed notices: the user's language, computed before `on_commit`. In the admin path it is the user's, not the admin's.
   - Invite: the inviter's language (the invitee is unknown), else the inviter's browser, else English.
   - allauth (`BotlyaAccountAdapter.send_mail`): the context user's language. The request's browser only counts when the requester is that user.
5. `locale/es/LC_MESSAGES/django.po` (Castilian, tú), with the compiled `django.mo` committed. `gettext` is added to the dev image only.
6. Tests: `core/tests/test_email_localization.py` covers the language rule, every template in es/en (this catches a stale `.mo`), and each flow end to end.
7. Docs: an ARCHITECTURE.md decision row; the invite row is updated.
8. First login without a saved language: the SPA (`stores/auth.ts` `applyUserLocale`) saves the language it is showing through `PATCH /api/auth/locale/`. It is best effort and never runs while impersonating. Mails sent outside the user's own request then use it too. `/auth/locale/` now only accepts `LANGUAGES` (`400 invalid_locale`).
9. Setup2FAModal "email sent" step: the duplicated title is gone. The visible body is plain text under the dialog title.

## Considerations
- The `.mo` must be recompiled and committed whenever an email string changes. A test fails if a Spanish string is missing.
- `makemessages` also collects admin `gettext` strings. They stay untranslated, and the admin stays English.

