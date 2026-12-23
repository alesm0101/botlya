# Plan: Catalan (ca) UI and transactional emails

**Task ID:** 123nx3kyequ
**Branch:** 123nx3kyequ/catalan-ui
**Status:** IMPLEMENTED

## Summary
Third interface language next to Spanish and English. pt/fr/de/it come later, following the same steps.

## Steps
1. `frontend/src/i18n/locales/ca.json`: full Catalan translation (tu), the same keys as `en.json`/`es.json`.
2. `frontend/src/i18n/index.ts`: register `ca` and add it to `UI_LANGUAGES`, which feeds both the login switcher and Profile → Interface language. Browser detection now picks any shipped language (`ca-ES` → `ca`) and falls back to English.
3. `frontend/src/stores/auth.ts`: on first login, save the detected language when it is any shipped one, not only `es`.
4. `backend/config/settings.py`: add `("ca", "Català")` to `LANGUAGES`, so `/auth/locale/` accepts it and emails use it.
5. `backend/locale/ca/LC_MESSAGES/django.po` + `.mo`: Catalan email strings.
6. Settings → Languages: the "Default language" select showed the raw code (`es`). It now shows the label (Base UI `items`).
7. `es.json`: removed the remaining voseo ("Cancelala", "Compartilo", "Asegurate").

## Adding another language later
1. Add `locales/<code>.json`.
2. Add the code to `UI_LANGUAGES` and `resources` in `i18n/index.ts`.
3. Add it to `LANGUAGES` in settings.
4. Run `makemessages -l <code>`, translate, run `compilemessages`, and commit the `.po` and `.mo`.

## Risks
- The translation is machine-made. A native speaker should review it before customers see it.
