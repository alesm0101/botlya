from datetime import date, timedelta

from django.utils import timezone as tz

from django.test import TestCase

from bookings.models import Appointment, Availability, AvailabilityOverride, Service
from bookings.slots import get_available_slots
from tenants.models import Tenant


class SlotCalculationTest(TestCase):
    def setUp(self):
        self.tenant = Tenant.objects.create(name="Acme Corp")
        self.service = Service.objects.create(
            tenant=self.tenant, name="Haircut",
            duration_minutes=30, buffer_minutes=0, capacity=1,
        )
        # Monday 09:00-12:00
        Availability.objects.create(
            service=self.service, day_of_week=0,
            start_time="09:00", end_time="12:00",
        )

    def _next_monday(self):
        today = date.today()
        days_ahead = 0 - today.weekday()
        if days_ahead <= 0:
            days_ahead += 7
        return today + timedelta(days=days_ahead)

    def test_basic_slots(self):
        monday = self._next_monday()
        slots = get_available_slots(self.service, monday)
        # 09:00-12:00 with 30min slots = 6 slots
        self.assertEqual(len(slots), 6)
        self.assertEqual(slots[0], {"start": "09:00", "end": "09:30"})
        self.assertEqual(slots[-1], {"start": "11:30", "end": "12:00"})

    def test_no_availability_returns_empty(self):
        # Tuesday has no availability
        monday = self._next_monday()
        tuesday = monday + timedelta(days=1)
        slots = get_available_slots(self.service, tuesday)
        self.assertEqual(slots, [])

    def test_closed_override_returns_empty(self):
        monday = self._next_monday()
        AvailabilityOverride.objects.create(
            service=self.service, date=monday, is_closed=True,
        )
        slots = get_available_slots(self.service, monday)
        self.assertEqual(slots, [])

    def test_custom_hours_override(self):
        monday = self._next_monday()
        AvailabilityOverride.objects.create(
            service=self.service, date=monday, is_closed=False,
            start_time="10:00", end_time="11:00",
        )
        slots = get_available_slots(self.service, monday)
        self.assertEqual(len(slots), 2)
        self.assertEqual(slots[0]["start"], "10:00")

    def test_existing_appointment_reduces_slots(self):
        monday = self._next_monday()
        from datetime import datetime
        starts = tz.make_aware(datetime.combine(monday, datetime.strptime("09:00", "%H:%M").time()))
        Appointment.objects.create(
            tenant=self.tenant, service=self.service,
            customer_name="John", starts_at=starts,
            ends_at=starts + timedelta(minutes=30),
            status="confirmed",
        )
        slots = get_available_slots(self.service, monday)
        # 09:00 slot is taken, 5 remaining
        self.assertEqual(len(slots), 5)
        self.assertEqual(slots[0]["start"], "09:30")

    def test_cancelled_appointment_does_not_reduce_slots(self):
        monday = self._next_monday()
        from datetime import datetime
        starts = tz.make_aware(datetime.combine(monday, datetime.strptime("09:00", "%H:%M").time()))
        Appointment.objects.create(
            tenant=self.tenant, service=self.service,
            customer_name="John", starts_at=starts,
            ends_at=starts + timedelta(minutes=30),
            status="cancelled",
        )
        slots = get_available_slots(self.service, monday)
        self.assertEqual(len(slots), 6)

    def test_capacity_allows_multiple_bookings(self):
        self.service.capacity = 2
        self.service.save()
        monday = self._next_monday()
        from datetime import datetime
        starts = tz.make_aware(datetime.combine(monday, datetime.strptime("09:00", "%H:%M").time()))
        Appointment.objects.create(
            tenant=self.tenant, service=self.service,
            customer_name="John", starts_at=starts,
            ends_at=starts + timedelta(minutes=30),
            status="confirmed",
        )
        slots = get_available_slots(self.service, monday)
        # Capacity=2, only 1 booking at 09:00, so still available
        self.assertEqual(len(slots), 6)
        self.assertEqual(slots[0]["start"], "09:00")

    def test_capacity_full_removes_slot(self):
        self.service.capacity = 2
        self.service.save()
        monday = self._next_monday()
        from datetime import datetime
        starts = tz.make_aware(datetime.combine(monday, datetime.strptime("09:00", "%H:%M").time()))
        for name in ("John", "Jane"):
            Appointment.objects.create(
                tenant=self.tenant, service=self.service,
                customer_name=name, starts_at=starts,
                ends_at=starts + timedelta(minutes=30),
                status="confirmed",
            )
        slots = get_available_slots(self.service, monday)
        self.assertEqual(len(slots), 5)
        self.assertEqual(slots[0]["start"], "09:30")

    def test_buffer_reduces_slots(self):
        self.service.buffer_minutes = 10
        self.service.save()
        monday = self._next_monday()
        slots = get_available_slots(self.service, monday)
        # 09:00-12:00 with 30min+10min buffer = 40min step
        # 09:00, 09:40, 10:20, 11:00, 11:40 = 5 slots (11:40+30=12:10 > 12:00? no, 11:40+30=12:10 > 12:00)
        # Actually: 09:00, 09:40, 10:20, 11:00, 11:40 -> 11:40+30=12:10 > 12:00, so only 4
        # Wait: 11:00+30=11:30 <= 12:00 OK, 11:40+30=12:10 > 12:00 SKIP
        # So: 09:00, 09:40, 10:20, 11:00 = 4 slots
        self.assertEqual(len(slots), 4)
        self.assertEqual(slots[0]["start"], "09:00")
        self.assertEqual(slots[1]["start"], "09:40")
