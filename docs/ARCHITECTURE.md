# Architecture

## Overview

Botlya is a multi-tenant SaaS — "Backend as a Service for websites." Each client (tenant) gets isolated data, users, permissions, and API access.

## Tech Stack

- **Backend:** Django 6.0, Django REST Framework, PostgreSQL 17
- **Frontend:** React, TypeScript, Vite (not yet initialized)
- **Infrastructure:** Docker Compose (db, backend, frontend services)
- **Auth:** Django Allauth (installed, not yet configured)

## Project Structure

```
botlya/
├── backend/
│   ├── config/           # Django project settings
│   │   ├── settings.py   # Environment-based config (django-environ)
│   │   ├── urls.py
│   │   ├── wsgi.py
│   │   └── asgi.py
│   ├── core/             # Shared utilities
│   │   ├── mixins.py     # TenantMixin, TimeStampedMixin
│   │   ├── permissions.py # DRF role-based permissions
│   │   ├── viewsets.py   # TenantViewSetMixin
│   │   └── apps.py
│   ├── tenants/          # Tenant model, profile, branches, middleware
│   │   ├── models.py     # Tenant, TenantProfile, TenantBranch
│   │   ├── middleware.py # TenantMiddleware (injects request.tenant)
│   │   ├── admin.py      # TenantProfile inline, TenantBranch admin
│   │   └── tests/
│   ├── accounts/         # Custom User model with roles
│   │   ├── models.py     # User (AbstractUser + tenant, role, branch)
│   │   ├── admin.py      # UserAdmin with tenant/role fields
│   │   └── tests/
│   ├── products/         # Products, categories, images
│   │   ├── models.py     # Category, Product, ProductImage
│   │   ├── admin.py      # ProductImage inline in ProductAdmin
│   │   └── tests/
│   ├── pages/            # Hierarchical static pages with blocks
│   │   ├── models.py     # Page, PageBlock
│   │   ├── admin.py      # Page admin with PageBlock inline
│   │   └── tests/
│   ├── bookings/         # Calendar and reservations
│   │   ├── models.py     # Service, Availability, AvailabilityOverride, Appointment
│   │   ├── slots.py      # Slot calculation logic
│   │   ├── admin.py
│   │   └── tests/
│   ├── billing/          # Plans, subscriptions, API keys
│   │   ├── models.py     # Plan, Subscription, APIKey
│   │   ├── authentication.py # APIKeyAuthentication
│   │   ├── throttling.py # PlanRateThrottle
│   │   ├── limits.py     # Plan limit validation
│   │   ├── admin.py
│   │   └── tests/
│   ├── api/              # REST API endpoints
│   │   ├── serializers.py # All DRF serializers
│   │   ├── viewsets.py   # All viewsets with tenant isolation
│   │   ├── urls.py       # Router config + Swagger/ReDoc
│   │   └── tests/
│   ├── blog/             # Blog posts and categories
│   │   ├── models.py     # PostCategory, Post
│   │   ├── admin.py      # Post admin with filters
│   │   └── tests/
│   ├── manage.py
│   └── requirements.txt
├── frontend/
│   └── Dockerfile
├── docs/
│   ├── ARCHITECTURE.md   # This file
│   └── plans/            # Implementation plans per ClickUp task
├── docker-compose.yml
├── .env.example
└── .env                  # Local only, not committed
```

## Key Patterns

### Abstract Mixins (core/mixins.py)

All tenant-scoped models inherit from `TenantMixin` which provides the `tenant` ForeignKey. `TimeStampedMixin` provides `created_at` and `updated_at`.

```python
class Product(TenantMixin, TimeStampedMixin):
    name = models.CharField(max_length=255)
    # tenant, created_at, updated_at are inherited
```

### Tenant Middleware

`TenantMiddleware` runs after `AuthenticationMiddleware`. It injects `request.tenant` from the authenticated user's tenant FK. Returns `None` for anonymous users or users without a tenant.

### Role-Based Permissions (core/permissions.py)

DRF permission classes based on user roles. Hierarchy: `IsSuperAdmin` (platform-level, no tenant) > `IsTenantAdmin` (superadmin/admin) > `IsTenantEditor` (+editor) > `IsTenantViewer` (all roles) > `IsTenantMember` (any authenticated user with a tenant).

### TenantViewSetMixin (core/viewsets.py)

Mixin for DRF ViewSets that enforces tenant isolation. `get_queryset()` auto-filters by `request.tenant`, `perform_create()` auto-sets the tenant. Returns 403 if user has no tenant.

### Environment Configuration

All sensitive and environment-specific values are read via `django-environ` from `.env`. See `.env.example` for available variables.

## Apps

| App | Status | Description |
|-----|--------|-------------|
| `core` | Implemented | Shared mixins, permissions, and viewset utilities |
| `tenants` | Implemented | Tenant model, middleware, admin |
| `accounts` | Implemented | Custom User model with roles, tenant, branch |
| `products` | Implemented | Products, categories, and product images |
| `pages` | Implemented | Hierarchical static pages with block-based content (Page + PageBlock) |
| `blog` | Implemented | Blog posts with categories, featured flag, and scheduled publishing |
| `api` | Implemented | REST endpoints with DRF, drf-spectacular docs, nested routers |
| `billing` | Implemented | Plans, subscriptions, API keys, rate limiting, plan limits |
| `bookings` | Implemented | Calendar/reservations: services, availability, overrides, appointments, slot calculation |

## Decisions

| Decision | Rationale |
|----------|-----------|
| Shared DB, tenant FK | Simpler than schema-per-tenant; sufficient for initial scale |
| `django-environ` | Clean env-based config, supports DATABASE_URL |
| Lazy FK in TenantMixin (`"tenants.Tenant"`) | Avoids circular imports, works with Django's lazy loading |
| Django 6.0 | Latest stable version at project init |
| Tenant.slug auto-generated | Slugify from name on save, allows custom override |
| TenantMiddleware after Auth | Needs authenticated user to resolve tenant |
| TenantProfile (OneToOne) | Unique business data (tax_id, fiscal_address, logo) separated from core Tenant model |
| TenantBranch (FK) | Supports both physical branches and internal departments via `type` field |
| User.tenant nullable | Platform superusers exist without a tenant |
| User.branch optional (SET_NULL) | Users can be associated with a branch/department |
| AUTH_USER_MODEL = accounts.User | Custom user from the start, avoids mid-project migration issues |
| Django Allauth | Handles authentication, email verification, social auth |
| App renamed: catalog → products | More generic, covers products and menu items |
| ProductImage as separate model | Supports multiple images per product with ordering and cover flag |
| Slug unique per tenant (Category, Product) | Same slug allowed across different tenants |
| Pages separate from Blog | Pages are hierarchical/static (navigation), Blog is chronological (feed) — different query patterns and admin UX |
| Page.parent self-referential FK (SET_NULL) | Enables unlimited nesting depth; children become root pages if parent is deleted |
| PageBlock with JSONField + ImageField | Block-based content system — flexible JSON per block type, Django-managed image uploads |
| Blog PostCategory separate from Product Category | Different domains (tech/news vs electronics/clothing), keeps apps independent |
| Post.status choices (draft/published/scheduled) | More flexible than boolean is_published, supports scheduled publishing |
| Post.author optional (SET_NULL) | Posts survive user deletion |
| IsSuperAdmin = platform staff without tenant | Distinct from tenant's "superadmin" role — platform vs tenant scope |
| TenantViewSetMixin for all tenant-scoped ViewSets | Centralizes tenant filtering and auto-assignment, prevents data leaks |
| Staff bypass on permissions and viewsets | `is_staff` users bypass tenant checks; see all data or filter by `?tenant=<id>` |
| Tenant.plan moved to Subscription model | Plan is now a FK via Subscription (OneToOne to Tenant), not a CharField on Tenant |
| APIKeyAuthentication (Bearer token) | API keys authenticate requests and set request.tenant from the key's tenant |
| PlanRateThrottle | Throttles API requests per month based on tenant's subscription plan limits |
| Plan limits via check_plan_limit() | Utility function to validate resource counts against plan limits before create |
| Service.capacity for concurrent bookings | capacity=1 for 1:1 appointments, capacity=N for group/table bookings |
| Slot calculation considers overrides > weekly availability | AvailabilityOverride for a date takes precedence over Availability |
| Public booking via APIKey auth | /api/bookings/book/ uses Bearer token to resolve tenant, no session needed |
| Centralized API app | All serializers, viewsets, and URLs in one app for cohesion |
| TenantPermissionMixin (action-based) | Read=IsTenantViewer, Create/Update=IsTenantEditor, Delete=IsTenantAdmin |
| drf-nested-routers for child resources | ProductImages and PageBlocks are nested under their parent |
| drf-spectacular for API docs | Auto-generated OpenAPI 3.0, Swagger UI at /api/docs/, ReDoc at /api/redoc/ |
| Nested viewsets without pagination | Child resources (images, blocks) return all items, not paginated |
