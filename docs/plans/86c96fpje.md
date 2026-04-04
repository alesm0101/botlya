# 03 — Adapt Django Admin, billing, and add tests for Workspace feature

**ClickUp:** https://app.clickup.com/t/86c96fpje
**Status:** TO DO
**Depends on:** 01 (86c96fph3), 02 (86c96fpj0)

## Context

After tickets 01 and 02, the Workspace model exists and API uses workspace scoping. This ticket completes the feature with admin, billing limits, and tests.

## Implementation

### 1. Admin

#### Workspace admin (`backend/tenants/admin.py`)
- Register Workspace with list_display: name, tenant, slug, active, created_at
- Add WorkspaceInline to TenantAdmin

#### WorkspaceAdminMixin (`backend/core/admin.py`)
Replace TenantAdminMixin logic for content admins:
- Filter queryset by `request.user.workspace`
- Auto-set workspace on save
- Limit FK dropdowns to user's workspace

Apply to: products, pages, blog, bookings, billing (APIKey) admin classes.

#### User admin
- Add `workspace` to fieldsets
- Filter workspace dropdown by user's tenant

### 2. Billing

#### Plan.max_workspaces
```python
max_workspaces = models.IntegerField(default=0, help_text="0 = unlimited")
```

Enforce limit on workspace creation.

#### Subscription stays tenant-scoped
No changes needed.

### 3. Tests

#### Model tests
- Workspace CRUD, auto-slug, unique_together
- Default workspace signal
- Content model workspace isolation

#### API tests
- WorkspaceViewSetMixin filtering
- Staff bypass with ?workspace=<id>
- Cross-workspace isolation
- APIKey workspace resolution

#### Admin tests
- WorkspaceAdminMixin filtering and auto-set

### 4. Documentation
- Update ARCHITECTURE.md with Workspace model, patterns, decisions
