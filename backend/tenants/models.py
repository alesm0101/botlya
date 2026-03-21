from django.db import models
from django.utils.text import slugify

from core.mixins import TimeStampedMixin


class Tenant(TimeStampedMixin):
    name = models.CharField(max_length=255)
    slug = models.SlugField(max_length=255, unique=True, blank=True)
    plan = models.CharField(max_length=50, default="starter")
    active = models.BooleanField(default=True)

    class Meta:
        ordering = ["name"]

    def __str__(self):
        return self.name

    def save(self, *args, **kwargs):
        if not self.slug:
            self.slug = slugify(self.name)
        super().save(*args, **kwargs)
