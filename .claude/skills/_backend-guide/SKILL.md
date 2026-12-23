---
description: Convenciones del backend Django de Botlya (tests, modelos UUID, mixins de tenant, staff vs superuser, API pública, contenido multilingüe, Swagger). Usar al escribir o revisar código Python del backend.
paths: "backend/**/*.py"
---

# Backend Guide

## Testing

- Todo nuevo modelo, vista, serializer y middleware DEBE tener tests correspondientes.
- Usar `TestCase` de Django para tests que dependen de la base de datos y `SimpleTestCase` para tests unitarios.
- Los archivos de tests van en un directorio `tests/` dentro de cada app (e.g., `tenants/tests/test_models.py`).
- Usar factories o métodos `setUp` para crear datos de prueba — evitar fixtures.
- Ejecutar tests con: `docker compose exec backend python manage.py test`

## Convenciones de código

- Usar vistas basadas en clases de Django y ViewSets de DRF.
- Todos los modelos que pertenezcan a un tenant DEBEN heredar de `TenantMixin` (de `core.mixins`).
- Todos los modelos DEBERÍAN heredar de `TimeStampedMixin` salvo que haya una razón específica para no hacerlo.
- Todo model DEBE declarar `id = models.UUIDField(primary_key=True, default=uuid.uuid4, editable=False)` como primer field (importar `uuid`). No depender del `BigAutoField` default de Django — usamos UUIDs por defecto para que las URLs admin no sean enumerables y para eliminar leakage de counts vía ids secuenciales. FKs a otros modelos locales se auto-resuelven a UUID sin declarar nada extra.
- Si un model necesita un identificador humano legible, agregar un `slug = models.SlugField(...)` aparte. El slug es el identificador navegable en la API pública; el UUID solo aparece en admin.
- Registrar todos los modelos en `admin.py`.

## Staff vs superuser

- Criterio: **la identidad (email, contraseña) y la propiedad (quién es owner de un tenant) quedan reservadas a los superusuarios; todo lo operativo sigue disponible para el staff.**
- Toda acción nueva que cambie el email o la contraseña de OTRO usuario, o que cree/quite ownership (`TenantMembership.is_owner`, invitaciones como owner), DEBE exigir `is_superuser` (o ser el owner legítimo del tenant en los flujos del SPA). No alcanza con `is_staff`.
- Lo operativo (contenido de cualquier tenant, hijack de no-staff, roles por workspace, crear usuarios sin ownership) puede usar `is_staff`.
- En el admin: `core.admin_mixins.SuperuserOnlyWriteMixin` para modelos de propiedad/permisos y para registros de identidad por usuario (solo superusuarios agregan, editan o borran — revocar identidad también es identidad). Si el modelo de identidad cuelga del usuario (cascade), sumarlo a `accounts.admin._identity_models()` para que staff pueda seguir borrando usuarios regulares. Si se suma una app de terceros que vincula identidad a un usuario (emails, cuentas sociales, 2FA, API keys personales), registrarla con este mixin.
- Hijack es solo soporte: todo endpoint nuevo que cambie identidad o propiedad DEBE rechazar sesiones impersonadas con `core.hijack.is_hijacked(request)` → `hijacked_forbidden_response()`.
- Endpoints anónimos que hacen POST (login, tokens, invitaciones, reset…) usan `permission_classes([CsrfEnforced])` (`core.csrf`), nunca `AllowAny` a secas: DRF no exige CSRF sin sesión autenticada (login CSRF).
- Tokens de un solo uso en links (2FA, activaciones) van en el fragmento de la URL (`#token=…`), nunca en el query string, y se consumen al usarse.
- Los admins con `SuperuserOnlyWriteMixin` no ofrecen acciones custom a staff (las acciones del admin no pasan por `has_change_permission`) y ocultan campos secretos (`secret_fields`).
- Antes de implementar un cambio de permisos, listar TODAS las vías que tocan el mismo dato (admin propio, admins de terceros, API, SPA, hijack, señales) y cubrirlas con tests por rol (superuser / staff / owner / miembro).
- Detalle y racional: `docs/ARCHITECTURE.md` → "Staff vs superuser".

## Public API (unauthenticated endpoints)

- **Nunca exponer ids internos** en respuestas públicas. Stripear `id` a nivel de recurso y de bloques/nested.
- **Nunca exponer datos personales de usuarios** (nombre, apellido, email, username) en respuestas públicas o de API key. Si un endpoint público necesita firma de autor, agregar un campo explícito y opt-in (p. ej. `byline` que el autor define) en el serializer público; no reutilizar `author_name` (que devuelve `null` sin sesión autenticada).
- FKs navegables se emiten como `*_slug` (y opcionalmente `*_name` para display): e.g. `category_slug`, `linked_service_slug`, `parent_slug`, `landing_page_slug`.
- Campos tenant/workspace internos (`workspace`, `tenant_id`, `translation_group`) NO van en payloads públicos.
- Para contenido JSON que referencia otras entidades por id (dynamic blocks: `service_list.category_id`, `booking.service_id`, etc.), reescribir id→slug en `SerializerMethodField.get_content()` al momento de serializar. La DB guarda ids (fuente de verdad); solo la respuesta pública se traduce.
- Traducciones entre locales: incluir `translations: [{locale, slug}]` inline en el detalle (ahorra round-trip) además del endpoint dedicado `/translations/` para hreflang.

## Contenido multilingual (Option B)

- Campos traducibles (name/title/slug/description/etc.) viven en tablas `<Entity>Translation`, NUNCA en la entidad canónica.
- La entidad canónica guarda sólo datos compartidos entre idiomas: FKs (category, parent, linked_service), campos físicos (price, stock, duration, capacity, hero_image), estado global (status, featured, auto_confirm).
- Unique constraint en translations: `(workspace, locale, slug)` + `(parent_fk, locale)`. Slug indexable por locale para URLs SEO-friendly.
- Endpoints nested: `<parent>/<id>/translations/` para CRUD de traducciones, `lookup_field="locale"` (e.g. `/api/pages/abc/translations/es/`).
- NO se puede borrar la traducción del `workspace.default_locale` (400 validation error).
- Blocks en `PageBlock` (canonical) + `PageBlockTranslation` (content por locale). Campo `enabled_locales = ArrayField` en el canonical: vacío = todos los locales soportados del workspace; lista específica = solo esos locales.
- Public API devuelve payload flattened para el locale solicitado. Fallback al `workspace.default_locale` cuando falta traducción de un bloque → se expone en `fallback_locales: {block_id: fallback_locale}` del response.

## API / Swagger

- Los endpoints con `@api_view` (function-based views) NO aparecen automáticamente en Swagger.
- DEBEN tener `@extend_schema` de `drf_spectacular` para documentar request, responses y tags.
- Los ViewSets aparecen automáticamente en Swagger, no necesitan `@extend_schema` salvo para personalizar.
