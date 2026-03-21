# Plan: TenantProfile and TenantBranch models

**Task ID:** 86c8yjfmq
**Branch:** 86c8yjfmq/tenant-profile-branch
**Status:** IMPLEMENTED

## Summary

Add TenantProfile (OneToOne) for unique business data and TenantBranch (FK) for branches/departments to the existing tenants app. TenantProfile holds tax ID, fiscal address, and logo. TenantBranch supports multiple branches and departments per tenant.

## Steps

1. **Add TenantProfile model** — OneToOne with Tenant, fields: tax_id, fiscal_address, logo
2. **Add TenantBranch model** — FK to Tenant, fields: name, type (branch/department), address, phone, email, is_main
3. **Update admin** — TenantProfile as inline in TenantAdmin, TenantBranch as separate admin with tenant filter
4. **Add Pillow to requirements** — needed for ImageField
5. **Configure MEDIA_URL and MEDIA_ROOT** in settings for file uploads
6. **Create and run migrations**
7. **Add tests** — for both models
8. **Verify** — Django starts, models visible in admin

## Files to create/modify

- `backend/tenants/models.py` — Add TenantProfile and TenantBranch models
- `backend/tenants/admin.py` — Add TenantProfileInline, TenantBranchAdmin
- `backend/tenants/tests/test_models.py` — Add tests for new models
- `backend/tenants/migrations/` — Auto-generated
- `backend/requirements.txt` — Add Pillow
- `backend/config/settings.py` — Add MEDIA_URL, MEDIA_ROOT

## Dependencies

- `Pillow` (for ImageField)

## Risks / Considerations

- Both models use TimeStampedMixin for created_at/updated_at
- TenantBranch uses TenantMixin (inherits tenant FK) instead of declaring it directly, for consistency
- Logo upload path uses tenant-specific directory to avoid conflicts
