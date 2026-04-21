from datetime import timedelta

from django.test import TestCase
from django.utils import timezone

from bookings.models import Appointment, Availability, AvailabilityOverride
from services.models import Service
from tenants.models import Tenant


def _make_service(workspace, duration=30):
    return Service.objects.create(workspace=workspace, duration_minutes=duration)


class AvailabilityModelTest(TestCase):
    def setUp(self):
        self.tenant = Tenant.objects.create(name="Acme Corp")
        self.workspace = self.tenant.tenants_workspace_set.first()
        self.service = _make_service(self.workspace)

    def test_create_availability(self):
        avail = Availability.objects.create(
            service=self.service, day_of_week=0,
            start_time="09:00", end_time="17:00",
        )
        avail.refresh_from_db()
        self.assertEqual(avail.day_of_week, 0)
        self.assertEqual(avail.start_time.strftime("%H:%M"), "09:00")

    def test_str_representation(self):
        avail = Availability.objects.create(
            service=self.service, day_of_week=0,
            start_time="09:00", end_time="17:00",
        )
        self.assertIn("Monday", str(avail))


class AvailabilityOverrideModelTest(TestCase):
    def setUp(self):
        self.tenant = Tenant.objects.create(name="Acme Corp")
        self.workspace = self.tenant.tenants_workspace_set.first()
        self.service = _make_service(self.workspace)

    def test_create_closed_override(self):
        override = AvailabilityOverride.objects.create(
            service=self.service, date="2026-12-25", is_closed=True,
        )
        self.assertTrue(override.is_closed)
        self.assertIn("closed", str(override))

    def test_unique_service_date(self):
        AvailabilityOverride.objects.create(
            service=self.service, date="2026-12-25", is_closed=True,
        )
        from django.db import IntegrityError
        with self.assertRaises(IntegrityError):
            AvailabilityOverride.objects.create(
                service=self.service, date="2026-12-25", is_closed=False,
            )


class AppointmentModelTest(TestCase):
    def setUp(self):
        self.tenant = Tenant.objects.create(name="Acme Corp")
        self.workspace = self.tenant.tenants_workspace_set.first()
        self.service = _make_service(self.workspace)

    def test_create_appointment(self):
        now = timezone.now()
        appt = Appointment.objects.create(
            workspace=self.workspace, service=self.service,
            customer_name="John Doe", starts_at=now,
            ends_at=now + timedelta(minutes=30),
        )
        self.assertEqual(appt.customer_name, "John Doe")
        self.assertEqual(appt.status, "pending")

    def test_auto_calculate_ends_at(self):
        now = timezone.now()
        appt = Appointment(
            workspace=self.workspace, service=self.service,
            customer_name="Bob", starts_at=now,
        )
        appt.save()
        expected_end = now + timedelta(minutes=30)
        self.assertEqual(
            appt.ends_at.replace(microsecond=0),
            expected_end.replace(microsecond=0),
        )
