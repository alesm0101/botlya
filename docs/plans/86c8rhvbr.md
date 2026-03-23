# Plan: Implement Calendar and Bookings module

**ClickUp Task:** [86c8rhvbr](https://app.clickup.com/t/86c8rhvbr)
**Status:** To Do
**Depends on:** 86c8rfcrv (base structure)

---

## Overview

New `bookings` Django app that allows each tenant to offer configurable reservation/appointment services to their end users. Supports 1:1 appointments (calls, consultations) and group bookings (tables, classes).

---

## Models

### Service
- `tenant` (FK via TenantMixin), `name`, `slug` (unique per tenant)
- `description` (text, blank), `duration_minutes`, `buffer_minutes` (default 0)
- `capacity` (default 1 — 1 for calls, N for tables/group)
- `is_active` (default True), `auto_confirm` (default True)
- Inherits `TimeStampedMixin`

### Availability
- `service` (FK), `day_of_week` (0=Mon..6=Sun)
- `start_time`, `end_time`
- Weekly recurring schedule

### AvailabilityOverride
- `service` (FK), `date`
- `is_closed` (default True)
- Optional `start_time`/`end_time` for custom hours on that date
- Takes precedence over weekly Availability

### Appointment
- `tenant` (FK via TenantMixin), `service` (FK)
- `customer_name`, `customer_email` (blank), `customer_phone` (blank)
- `starts_at` (UTC), `ends_at` (UTC, computed from duration)
- `status`: pending | confirmed | cancelled
- `notes` (text, blank)
- Inherits `TimeStampedMixin`

---

## API Endpoints

### Tenant Admin (authenticated, tenant-scoped)
| Method | Endpoint | Permission |
|--------|----------|------------|
| CRUD | `/api/bookings/services/` | Editor+ |
| CRUD | `/api/bookings/services/{id}/availabilities/` | Editor+ (nested) |
| CRUD | `/api/bookings/services/{id}/overrides/` | Editor+ (nested) |
| GET | `/api/bookings/appointments/` | Viewer+ |
| PATCH | `/api/bookings/appointments/{id}/` | Editor+ (status only) |

### Public (API key auth, no user auth)
| Method | Endpoint | Description |
|--------|----------|-------------|
| GET | `/api/bookings/services/{id}/slots/?date=YYYY-MM-DD` | Available slots for a date |
| POST | `/api/bookings/book/` | Create appointment |

---

## Business Logic

1. **Slot generation**: For a given date + service, generate slots from Availability (or Override if exists). Each slot = start_time, spaced by `duration_minutes + buffer_minutes`.
2. **Conflict validation**: Count active (non-cancelled) appointments overlapping the requested slot. Reject if count >= `service.capacity`.
3. **Auto-confirm**: If `service.auto_confirm=True`, appointment is created as "confirmed"; otherwise "pending".
4. **Timezone**: All DateTimes stored in UTC. Use tenant's timezone (TenantProfile) for slot calculation and display.
5. **Override precedence**: If an `AvailabilityOverride` exists for the date, use it instead of weekly `Availability`. If `is_closed=True`, return no slots.
6. **Plan limits**: Enforce via `check_plan_limit()` on service count and appointment count per tenant.

---

## Implementation Steps

1. Create `bookings` app (`startapp`)
2. Define models (Service, Availability, AvailabilityOverride, Appointment)
3. Add admin configuration
4. Add serializers in `api/serializers.py`
5. Add viewsets in `api/viewsets.py` (tenant-scoped + public slot/book endpoints)
6. Register routes in `api/urls.py`
7. Add slot generation utility (`bookings/slots.py`)
8. Add conflict validation on booking
9. Write tests
10. Update ARCHITECTURE.md

---

## Decisions

| Decision | Rationale |
|----------|-----------|
| `capacity` field on Service | Supports both 1:1 (calls) and N:1 (tables) without separate models |
| `buffer_minutes` on Service | Allows prep/cleanup time between bookings |
| `AvailabilityOverride` model | Handles holidays/exceptions without complicating weekly availability |
| `auto_confirm` per service | Some services need manual review, others don't |
| `ends_at` stored (not computed) | Simplifies overlap queries |
| Public endpoints via API key | End users (customers of tenants) don't have accounts |
| Slug unique per tenant | Clean URLs for public booking pages |
