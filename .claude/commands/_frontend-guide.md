# Frontend Guide

## Metodología
- Siempre usar TDD (Test-Driven Development): escribir los tests primero, verificar que fallan, luego implementar el código para que pasen.

## Dependencias
- En package.json usar siempre versiones fijas (sin `^` ni `~`). Ejemplo: `"react": "19.1.0"` en vez de `"react": "^19.1.0"`.

## Accesibilidad (a11y)
- Todos los elementos interactivos DEBEN ser accesibles con teclado y screen readers.
- Botones e inputs DEBEN tener `aria-label` cuando no tienen texto visible.
- Grupos de controles relacionados DEBEN usar `role="group"` con `aria-label`.
- Botones toggle DEBEN usar `aria-pressed` para indicar estado.
- Imágenes decorativas usan `aria-hidden="true"`, imágenes con contenido usan `alt`.
- Formularios: cada input DEBE tener un `<Label>` asociado (via `htmlFor`).
- Errores de formulario DEBEN ser anunciados (via `role="alert"` o `aria-live`).
- Contraste de colores DEBE cumplir WCAG AA mínimo.

## Internacionalización (i18n)
- Todo texto visible al usuario DEBE usar `useTranslation()` y claves de traducción (`t('key')`).
- NUNCA hardcodear strings visibles al usuario en los componentes.
- Archivos de traducción en `src/i18n/locales/{lang}.json` (en, es).
- Estructura de claves: `{module}.{section}.{key}` (e.g., `auth.login.title`).
- Al crear una nueva página o componente con texto, agregar las claves en todos los archivos de idioma.
