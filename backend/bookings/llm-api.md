# Bookings API Reference

> Last updated: 2026-04-16

> **Note:** Service model has been moved to the `services` app. See `backend/services/llm-api.md` for Service CRUD, categories, and blocks. The `/api/bookings/services/` endpoints below are kept as aliases for backwards compatibility.

## Availabilities (nested under service)

### GET /api/bookings/services/:service_id/availabilities/
- Auth: IsTenantViewer
- Response 200: `[{id, day_of_week, start_time, end_time, created_at, updated_at}]`
- Response 403: `{"detail": "..."}`
- Notes: NOT paginated.

### POST /api/bookings/services/:service_id/availabilities/
- Auth: IsTenantEditor
- Request: `{day_of_week (0-6), start_time, end_time}`
- Response 201: `{id, day_of_week, start_time, end_time, created_at, updated_at}`
- Response 400/403
- Notes: `service` auto-set from URL.

### GET/PUT/PATCH /api/bookings/services/:service_id/availabilities/:id/
- Auth: IsTenantViewer (GET) / IsTenantEditor (PUT/PATCH)
- Response 200/400/403/404

### DELETE /api/bookings/services/:service_id/availabilities/:id/
- Auth: IsTenantAdmin
- Response 204/403/404

---

## Availability Overrides (nested under service)

### GET /api/bookings/services/:service_id/overrides/
- Auth: IsTenantViewer
- Response 200: `[{id, date, is_closed, start_time, end_time, created_at, updated_at}]`
- Notes: NOT paginated.

### POST /api/bookings/services/:service_id/overrides/
- Auth: IsTenantEditor
- Request: `{date, is_closed?, start_time?, end_time?}`
- Response 201/400/403
- Notes: `service` auto-set from URL. Unique per service+date.

### GET/PUT/PATCH /api/bookings/services/:service_id/overrides/:id/
- Auth: IsTenantViewer (GET) / IsTenantEditor (PUT/PATCH)
- Response 200/400/403/404

### DELETE /api/bookings/services/:service_id/overrides/:id/
- Auth: IsTenantAdmin
- Response 204/403/404

---

## Appointments

### GET /api/bookings/appointments/
- Auth: IsTenantViewer
- Response 200: `{count, next, previous, results: [{id, service, service_name, customer_name, customer_email, customer_phone, starts_at, ends_at, status, notes, created_at, updated_at}]}`
- Response 403: `{"detail": "..."}`
- Notes: Paginated. Filtered by tenant.

### PATCH /api/bookings/appointments/:id/
- Auth: IsTenantEditor
- Request: `{status?}` (confirm/cancel)
- Response 200/403/404
- Notes: Only PATCH and DELETE allowed (no POST — use public booking endpoint).

### DELETE /api/bookings/appointments/:id/
- Auth: IsTenantAdmin
- Response 204/403/404

---

## Public Booking

### POST /api/bookings/book/
- Auth: APIKeyAuthentication (Bearer token)
- Request: `{service, customer_name, starts_at, customer_email?, customer_phone?, notes?}`
- Response 201: `{id, service, customer_name, customer_email, customer_phone, starts_at, ends_at, status, notes}`
- Response 400: `{"starts_at": "This time slot is no longer available."}`
- Response 403: `{"detail": "API key authentication required for public booking."}`
- Notes: `ends_at` auto-calculated from service.duration_minutes. `status` set to "confirmed" if service.auto_confirm else "pending". Validates capacity conflicts. `tenant` resolved from API key.
