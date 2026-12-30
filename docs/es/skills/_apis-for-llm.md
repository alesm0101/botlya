---
description: Genera o actualiza la referencia de APIs para LLMs
argument-hint: "[app ...]"
---

# APIs for LLM

Genera o actualiza los archivos `llm-api.md` dentro de cada app del backend, y el índice en `docs/llm-apis.md`. Estos archivos sirven como contexto rápido para que Claude conozca las APIs disponibles sin tener que analizar el código.

## Estructura de archivos

```
backend/<app>/llm-api.md      ← referencia de endpoints por app
docs/llm-apis.md              ← índice con links a cada app
```

## Formato por endpoint

```
### [METHOD] [URL]
- Auth: [permission requerido]
- Request: [campos del body o query params]
- Response 200: [campos principales del response]
- Response 201: [campos si aplica]
- Response 400: [ejemplo de error de validación]
- Response 403: {"detail": "..."}
- Response 404: {"detail": "Not found."}
- Notes: [notas relevantes, e.g., "auto-sets tenant", "paginated"]
```

## Argumentos (opcionales)

Si se invoca con un argumento, solo actualiza las apps indicadas. Ejemplos:
- `/_apis-for-llm blog` — solo regenera `backend/blog/llm-api.md`
- `/_apis-for-llm blog pages` — regenera blog y pages
- `/_apis-for-llm` (sin argumentos) — regenera TODAS las apps

## Instrucciones

1. **Leer** `backend/api/urls.py` para obtener los endpoints registrados (de las apps en scope).
2. **Leer** `backend/api/serializers.py` para conocer los campos de entrada y salida.
3. **Leer** `backend/api/viewsets.py` para conocer los permisos, acciones custom y comportamiento especial.
4. **Leer** `backend/config/settings.py` para obtener la configuración de DRF (paginación, autenticación).
5. **Para cada app en scope**:
   - **Si `backend/<app>/llm-api.md` no existe**: crearlo con todos los endpoints de esa app.
   - **Si ya existe**: actualizarlo con los cambios (agregar nuevos endpoints, modificar los cambiados, eliminar los removidos).
6. **Actualizar `docs/llm-apis.md`** solo si se agregó una nueva app — agregar el link al índice.

## Reglas

- El archivo debe estar en **inglés**.
- Incluir TODOS los endpoints de cada app, incluyendo los nested y las acciones custom.
- Documentar los permisos de cada endpoint (IsTenantViewer, IsTenantEditor, IsTenantAdmin).
- Documentar los campos read_only y los que se auto-asignan (tenant, author, slug).
- Documentar TODOS los posibles response codes en cada endpoint (200/201, 400, 403, 404).
- Incluir la URL base de la documentación interactiva (Swagger, ReDoc) en el índice.
- Agregar un header con la fecha de última actualización en cada archivo.
- Al agregar una nueva app, agregarla también al índice en `docs/llm-apis.md`.
