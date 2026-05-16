from django.apps import AppConfig


class PagesConfig(AppConfig):
    default_auto_field = "django.db.models.BigAutoField"
    name = "pages"

    def ready(self):
        import pages.signals  # noqa: F401

        # Decompression-bomb defense: cap pixel count well below Pillow's
        # default (~178M). Setting it in AppConfig.ready (instead of in
        # settings.py) guarantees Django has finished its own initialisation
        # and gives any code that imports PIL at module load a consistent
        # limit.
        try:
            from PIL import Image as _PILImage
            _PILImage.MAX_IMAGE_PIXELS = 24_000_000  # ~24 MP
        except ImportError:
            pass
