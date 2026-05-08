from django.apps import AppConfig


class UserSessionsConfig(AppConfig):
    default_auto_field = "django.db.models.BigAutoField"
    name = "user_sessions"
    verbose_name = "User Sessions"

    def ready(self):
        # Wire login/logout signal handlers that maintain the UserSession
        # shadow rows. Importing here avoids circular imports at startup.
        from . import signals  # noqa: F401
