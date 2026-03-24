from django.contrib import admin

from core.admin import TenantAdminMixin

from .models import Appointment, Availability, AvailabilityOverride, Service


class AvailabilityInline(admin.TabularInline):
    model = Availability
    extra = 1


class AvailabilityOverrideInline(admin.TabularInline):
    model = AvailabilityOverride
    extra = 0


@admin.register(Service)
class ServiceAdmin(TenantAdminMixin, admin.ModelAdmin):
    list_display = ("name", "slug", "duration_minutes", "capacity", "is_active", "auto_confirm", "tenant")
    list_filter = ("is_active", "auto_confirm", "tenant")
    search_fields = ("name", "slug")
    prepopulated_fields = {"slug": ("name",)}
    inlines = [AvailabilityInline, AvailabilityOverrideInline]


@admin.register(Appointment)
class AppointmentAdmin(TenantAdminMixin, admin.ModelAdmin):
    list_display = ("customer_name", "service", "starts_at", "ends_at", "status", "tenant")
    list_filter = ("status", "tenant", "service")
    search_fields = ("customer_name", "customer_email", "customer_phone")
    date_hierarchy = "starts_at"
