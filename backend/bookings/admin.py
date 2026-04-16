from django.contrib import admin

from core.admin import WorkspaceAdminMixin

from .models import Appointment


@admin.register(Appointment)
class AppointmentAdmin(WorkspaceAdminMixin, admin.ModelAdmin):
    list_display = ("customer_name", "service", "starts_at", "ends_at", "status", "workspace")
    list_filter = ("status", "workspace", "service")
    search_fields = ("customer_name", "customer_email", "customer_phone")
    date_hierarchy = "starts_at"
