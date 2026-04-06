# Frontend Guide

## Metodología
- Siempre usar TDD (Test-Driven Development): escribir los tests primero, verificar que fallan, luego implementar el código para que pasen.

## Dependencias
- En package.json usar siempre versiones fijas (sin `^` ni `~`). Ejemplo: `"react": "19.1.0"` en vez de `"react": "^19.1.0"`.

## Internacionalización (i18n)
- Todo texto visible al usuario DEBE usar `useTranslation()` y claves de traducción (`t('key')`).
- NUNCA hardcodear strings visibles al usuario en los componentes.
- Archivos de traducción en `src/i18n/locales/{lang}.json` (en, es).
- Estructura de claves: `{module}.{section}.{key}` (e.g., `auth.login.title`).
- Al crear una nueva página o componente con texto, agregar las claves en todos los archivos de idioma.
