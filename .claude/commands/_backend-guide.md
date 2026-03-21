---
description: Backend development guidelines for Django
---

# Backend Guide

## Testing

- Every new model, view, serializer, and middleware MUST have corresponding tests.
- Use Django's `TestCase` for database-dependent tests and `SimpleTestCase` for unit tests.
- Test files go in a `tests/` directory inside each app (e.g., `tenants/tests/test_models.py`).
- Use factories or `setUp` methods to create test data — avoid fixtures.
- Run tests with: `docker compose exec backend python manage.py test`

## Code Conventions

- Use Django's class-based views and DRF ViewSets.
- All models that belong to a tenant MUST inherit from `TenantMixin` (from `core.mixins`).
- All models SHOULD inherit from `TimeStampedMixin` unless there's a specific reason not to.
- Register all models in `admin.py`.
