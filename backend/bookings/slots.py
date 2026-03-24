from datetime import datetime, time, timedelta

from django.utils import timezone as tz

from .models import Appointment, Availability, AvailabilityOverride


def get_available_slots(service, date):
    """
    Calculate available time slots for a service on a given date.

    Returns a list of dicts: [{"start": "09:00", "end": "09:30"}, ...]
    Considers: weekly availability, overrides, existing appointments, capacity, buffer.
    """
    # Check for override first
    override = AvailabilityOverride.objects.filter(service=service, date=date).first()
    if override and override.is_closed:
        return []

    if override and not override.is_closed and override.start_time and override.end_time:
        time_ranges = [(override.start_time, override.end_time)]
    else:
        # Get weekly availability for this day of week
        day_of_week = date.weekday()
        availabilities = Availability.objects.filter(
            service=service, day_of_week=day_of_week
        )
        if not availabilities.exists():
            return []
        time_ranges = [(a.start_time, a.end_time) for a in availabilities]

    # Get existing active appointments for this date
    date_start = datetime.combine(date, time.min)
    date_end = datetime.combine(date, time.max)
    existing_appointments = Appointment.objects.filter(
        service=service,
        starts_at__date=date,
        status__in=("pending", "confirmed"),
    )

    duration = timedelta(minutes=service.duration_minutes)
    buffer = timedelta(minutes=service.buffer_minutes)
    slot_step = duration + buffer

    slots = []
    for range_start, range_end in time_ranges:
        current = tz.make_aware(datetime.combine(date, range_start))
        end_limit = tz.make_aware(datetime.combine(date, range_end))

        while current + duration <= end_limit:
            slot_start = current
            slot_end = current + duration

            # Count overlapping appointments for this slot
            overlapping = existing_appointments.filter(
                starts_at__lt=slot_end,
                ends_at__gt=slot_start,
            ).count()

            if overlapping < service.capacity:
                slots.append({
                    "start": slot_start.strftime("%H:%M"),
                    "end": slot_end.strftime("%H:%M"),
                })

            current += slot_step

    return slots
