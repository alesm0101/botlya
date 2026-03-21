# Plan: Accounts app - Custom User model with roles

**Task ID:** 86c8rp2pg
**Branch:** 86c8rp2pg/custom-user-model
**Status:** IMPLEMENTED

## Summary

Create the `accounts` app with a custom User model (AbstractUser) that includes tenant FK, role, and optional branch FK. Set AUTH_USER_MODEL and configure Django Allauth. Requires database reset since AUTH_USER_MODEL is changing after initial migrations.

## Steps

1. **Create `accounts` app** — models, admin, apps.py
2. **Implement custom User model** — extending AbstractUser with:
   - `tenant` FK to Tenant (nullable for superusers without tenant)
   - `role` choices (superadmin, admin, editor, viewer)
   - `branch` FK to TenantBranch (optional, nullable)
3. **Set AUTH_USER_MODEL** — `accounts.User` in settings.py
4. **Add `accounts` to INSTALLED_APPS**
5. **Configure Django Allauth** — add to INSTALLED_APPS, set SITE_ID, authentication backends
6. **Register User in admin** — with tenant and role filters
7. **Reset database and recreate migrations** — required because AUTH_USER_MODEL changed after initial auth migrations
8. **Add tests** — user creation, role assignment, tenant/branch relationships
9. **Verify** — Django starts, User model works in admin

## Files to create/modify

- `backend/accounts/__init__.py` — New app (new)
- `backend/accounts/apps.py` — App config (new)
- `backend/accounts/models.py` — Custom User model (new)
- `backend/accounts/admin.py` — User admin (new)
- `backend/accounts/tests/` — Tests (new)
- `backend/accounts/migrations/` — Auto-generated (new)
- `backend/config/settings.py` — AUTH_USER_MODEL, INSTALLED_APPS, Allauth config

## Dependencies

- None (django-allauth already in requirements)

## Risks / Considerations

- **Database reset required**: changing AUTH_USER_MODEL after initial migrations means we must delete all existing migrations, drop the DB, and recreate. This is safe since we're in early development with no production data.
- Tenant FK on User is nullable (`null=True, blank=True`) so platform superusers (without tenant) can exist.
- The existing superuser (`admin/admin123`) will be lost and must be recreated after DB reset.
- TenantMiddleware tests need updating since User model now has a tenant field.
