from django.apps import AppConfig


class CoreConfig(AppConfig):
    default_auto_field = "django.db.models.BigAutoField"
    name = "core"

    def ready(self):
        # Wire django-hijack signals -> AuditLog so impersonation start/end
        # leaves a permanent paper trail attributed to the hijacker.
        from . import signals  # noqa: F401
