---
description: Guía de desarrollo backend para Django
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

## API / Swagger

- Los endpoints con `@api_view` (function-based views) NO aparecen automáticamente en Swagger.
- DEBEN tener `@extend_schema` de `drf_spectacular` para documentar request, responses y tags.
- Los ViewSets aparecen automáticamente en Swagger, no necesitan `@extend_schema` salvo para personalizar.
