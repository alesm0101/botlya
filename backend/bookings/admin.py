from django.contrib import admin

from core.admin import WorkspaceAdminMixin

from .models import Appointment, Availability, AvailabilityOverride, Service


class AvailabilityInline(admin.TabularInline):
    model = Availability
    extra = 1


class AvailabilityOverrideInline(admin.TabularInline):
    model = AvailabilityOverride
    extra = 0


@admin.register(Service)
class ServiceAdmin(WorkspaceAdminMixin, admin.ModelAdmin):
    list_display = ("name", "slug", "duration_minutes", "capacity", "is_active", "auto_confirm", "workspace")
    list_filter = ("is_active", "auto_confirm", "workspace")
    search_fields = ("name", "slug")
    prepopulated_fields = {"slug": ("name",)}
    inlines = [AvailabilityInline, AvailabilityOverrideInline]


@admin.register(Appointment)
class AppointmentAdmin(WorkspaceAdminMixin, admin.ModelAdmin):
    list_display = ("customer_name", "service", "starts_at", "ends_at", "status", "workspace")
    list_filter = ("status", "workspace", "service")
    search_fields = ("customer_name", "customer_email", "customer_phone")
    date_hierarchy = "starts_at"
