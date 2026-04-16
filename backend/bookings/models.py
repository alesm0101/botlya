from django.db import models
from django.utils.text import slugify

from core.mixins import TimeStampedMixin, WorkspaceMixin


STATUS_CHOICES = [
    ("draft", "Draft"),
    ("active", "Active"),
    ("archived", "Archived"),
]


DAY_CHOICES = [
    (0, "Monday"),
    (1, "Tuesday"),
    (2, "Wednesday"),
    (3, "Thursday"),
    (4, "Friday"),
    (5, "Saturday"),
    (6, "Sunday"),
]


class Service(WorkspaceMixin, TimeStampedMixin):
    name = models.CharField(max_length=255)
    slug = models.SlugField(max_length=255, blank=True)
    description = models.TextField(blank=True)
    duration_minutes = models.PositiveIntegerField()
    buffer_minutes = models.PositiveIntegerField(default=0)
    capacity = models.PositiveIntegerField(default=1)
    status = models.CharField(max_length=20, choices=STATUS_CHOICES, default="draft")
    auto_confirm = models.BooleanField(default=True)

    class Meta:
        ordering = ["name"]
        unique_together = ["workspace", "slug"]

    def __str__(self):
        return self.name

    def save(self, *args, **kwargs):
        if not self.slug:
            self.slug = slugify(self.name)
        super().save(*args, **kwargs)


class Availability(TimeStampedMixin):
    service = models.ForeignKey(
        Service, on_delete=models.CASCADE, related_name="availabilities"
    )
    day_of_week = models.IntegerField(choices=DAY_CHOICES)
    start_time = models.TimeField()
    end_time = models.TimeField()

    class Meta:
        verbose_name_plural = "availabilities"
        ordering = ["day_of_week", "start_time"]

    def __str__(self):
        return f"{self.service.name} - {self.get_day_of_week_display()} {self.start_time}-{self.end_time}"


class AvailabilityOverride(TimeStampedMixin):
    service = models.ForeignKey(
        Service, on_delete=models.CASCADE, related_name="overrides"
    )
    date = models.DateField()
    is_closed = models.BooleanField(default=True)
    start_time = models.TimeField(null=True, blank=True)
    end_time = models.TimeField(null=True, blank=True)

    class Meta:
        ordering = ["date"]
        unique_together = ["service", "date"]

    def __str__(self):
        if self.is_closed:
            return f"{self.service.name} - {self.date} (closed)"
        return f"{self.service.name} - {self.date} {self.start_time}-{self.end_time}"


class Appointment(WorkspaceMixin, TimeStampedMixin):
    STATUS_CHOICES = [
        ("pending", "Pending"),
        ("confirmed", "Confirmed"),
        ("cancelled", "Cancelled"),
    ]

    service = models.ForeignKey(
        Service, on_delete=models.CASCADE, related_name="appointments"
    )
    customer_name = models.CharField(max_length=255)
    customer_email = models.EmailField(blank=True)
    customer_phone = models.CharField(max_length=50, blank=True)
    starts_at = models.DateTimeField()
    ends_at = models.DateTimeField()
    status = models.CharField(max_length=20, choices=STATUS_CHOICES, default="pending")
    notes = models.TextField(blank=True)

    class Meta:
        ordering = ["starts_at"]

    def __str__(self):
        return f"{self.customer_name} - {self.service.name} ({self.starts_at})"

    def save(self, *args, **kwargs):
        if not self.pk and not self.ends_at:
            from datetime import timedelta
            self.ends_at = self.starts_at + timedelta(minutes=self.service.duration_minutes)
        super().save(*args, **kwargs)
