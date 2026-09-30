from django.apps import AppConfig


class CoreConfig(AppConfig):
    default_auto_field = "django.db.models.BigAutoField"
    name = "core"

    def ready(self):
        # Wire django-hijack signals -> AuditLog so impersonation start/end
        # leaves a permanent paper trail attributed to the hijacker.
        from . import checks, signals  # noqa: F401
        # Media file cleanup: delete storage files on hard-delete / image
        # replacement, scheduled via transaction.on_commit (core/files.py).
        from .files import register_media_cleanup

        register_media_cleanup()
