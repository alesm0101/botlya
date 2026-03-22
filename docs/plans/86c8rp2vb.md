# Plan: Multi-tenant middleware and role-based permissions

**Task ID:** 86c8rp2vb
**Branch:** 86c8rp2vb/tenant-permissions
**Status:** IMPLEMENTED

## Summary

Implement DRF permissions and a tenant-filtering mixin for ViewSets. This provides the isolation layer so that all API operations are automatically scoped to the current tenant, and access is controlled by user role.

## Steps

1. **Create `core/permissions.py`** — DRF permission classes based on user roles:
   - `IsSuperAdmin` — only platform superadmins (User.tenant is None + is_staff)
   - `IsTenantAdmin` — tenant admins (role = superadmin or admin)
   - `IsTenantEditor` — editors and above (role in superadmin, admin, editor)
   - `IsTenantViewer` — any authenticated user with a tenant (role in superadmin, admin, editor, viewer)
   - `IsTenantMember` — shorthand: authenticated + has a tenant

2. **Create `core/viewsets.py`** — `TenantViewSetMixin` that:
   - Overrides `get_queryset()` to filter by `request.tenant`
   - Overrides `perform_create()` to auto-set `tenant = request.tenant`
   - Returns 403 if user has no tenant

3. **Add tests** — `core/tests/test_permissions.py` and `core/tests/test_viewsets.py`
   - Test each permission class with different roles
   - Test tenant filtering in queryset
   - Test auto-assignment of tenant on create
   - Test that users without a tenant get 403

## Files to create/modify

- `backend/core/permissions.py` — Role-based DRF permission classes (new)
- `backend/core/viewsets.py` — TenantViewSetMixin (new)
- `backend/core/tests/__init__.py` (new)
- `backend/core/tests/test_permissions.py` — Permission tests (new)
- `backend/core/tests/test_viewsets.py` — Tenant filtering tests (new)

## Dependencies

- None (DRF already installed)

## Risks / Considerations

- Permission hierarchy: superadmin > admin > editor > viewer
- `IsSuperAdmin` is for platform-level operations (no tenant), distinct from tenant's "superadmin" role
- TenantViewSetMixin only works with models inheriting TenantMixin
- No changes to existing middleware — it already sets `request.tenant`
