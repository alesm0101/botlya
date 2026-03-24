# Plan: Implement Calendar and Bookings module

**Task ID:** 86c8rhvbr
**Branch:** 86c8rhvbr/bookings-app
**Status:** IMPLEMENTED

## Summary

Create the `bookings` app with Service, Availability, AvailabilityOverride, and Appointment models. Services define bookable resources with capacity and buffer time. Availability sets weekly schedules. Overrides handle holidays/closures. Appointments are bookings with conflict validation. Includes admin CRUD endpoints and public slots/booking endpoints.

## Steps

1. **Create `bookings` app** — models, admin, apps.py, tests
2. **Implement Service model** — TenantMixin + TimeStampedMixin: name, slug, description, duration_minutes, buffer_minutes, capacity, is_active, auto_confirm. unique_together: tenant+slug
3. **Implement Availability model** — TimeStampedMixin: service FK, day_of_week (0-6), start_time, end_time
4. **Implement AvailabilityOverride model** — TimeStampedMixin: service FK, date, is_closed, start_time, end_time (optional custom hours)
5. **Implement Appointment model** — TenantMixin + TimeStampedMixin: service FK, customer_name, customer_email, customer_phone, starts_at, ends_at, status (pending/confirmed/cancelled), notes
6. **Implement slot calculation logic** — given a service + date, compute available time slots considering availability, overrides, existing appointments, capacity, and buffer
7. **Add admin** — Service with Availability and Override inlines, Appointment admin with filters
8. **Add serializers** — Service, Availability, AvailabilityOverride, Appointment, slot response
9. **Add viewsets** — CRUD for services/availability/overrides/appointments (tenant-scoped), public slots + booking
10. **Add URL routing** — nested routes under /api/bookings/
11. **Add `bookings` to INSTALLED_APPS**
12. **Create and run migrations**
13. **Add tests** — models, slot calculation, booking conflicts, capacity, buffer, overrides

## Files to create/modify

- `backend/bookings/__init__.py` (new)
- `backend/bookings/apps.py` (new)
- `backend/bookings/models.py` — Service, Availability, AvailabilityOverride, Appointment (new)
- `backend/bookings/slots.py` — Slot calculation logic (new)
- `backend/bookings/admin.py` (new)
- `backend/bookings/tests/__init__.py` (new)
- `backend/bookings/tests/test_models.py` (new)
- `backend/bookings/tests/test_slots.py` (new)
- `backend/api/serializers.py` — Add booking serializers
- `backend/api/viewsets.py` — Add booking viewsets
- `backend/api/urls.py` — Add booking routes
- `backend/config/settings.py` — Add bookings to INSTALLED_APPS

## Dependencies

- None

## Risks / Considerations

- Slot calculation must account for capacity (multiple concurrent bookings allowed)
- Buffer time between appointments reduces available slots
- Override takes precedence over weekly availability for that date
- All times stored in UTC
- Public booking endpoint uses APIKeyAuthentication to resolve tenant
- auto_confirm determines initial appointment status
