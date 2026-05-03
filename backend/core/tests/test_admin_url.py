"""Verify the Django admin URL is configurable via DJANGO_ADMIN_URL.

Defense-in-depth: production overrides the default `/admin/` slug with
a long, random, non-guessable value to cut bot/scanner traffic. The
test confirms that the override actually moves the admin and that the
old `/admin/` path 404s when the env var is set.
"""
from django.test import TestCase, override_settings
from django.urls import clear_url_caches

import config.urls


def _reload_urls():
    """Force urls.py to re-evaluate settings.DJANGO_ADMIN_URL."""
    import importlib

    importlib.reload(config.urls)
    clear_url_caches()


class AdminUrlTests(TestCase):
    def setUp(self):
        clear_url_caches()

    def tearDown(self):
        # Restore the default URL conf for subsequent tests.
        _reload_urls()

    @override_settings(
        DJANGO_ADMIN_URL="staff-secret/",
        ROOT_URLCONF="config.urls",
    )
    def test_custom_admin_slug_serves_admin(self):
        _reload_urls()
        response = self.client.get("/staff-secret/", follow=False)
        # Either 200 (login page) or 302 (redirect to login) — both confirm
        # the admin app responded at the custom slug.
        self.assertIn(response.status_code, (200, 302))

    @override_settings(
        DJANGO_ADMIN_URL="staff-secret/",
        ROOT_URLCONF="config.urls",
    )
    def test_default_admin_slug_404s_when_overridden(self):
        _reload_urls()
        response = self.client.get("/admin/", follow=False)
        self.assertEqual(response.status_code, 404)

    def test_default_admin_slug_works_without_override(self):
        # No @override_settings: confirm the unchanged default keeps
        # `/admin/` reachable so dev workflows don't break.
        response = self.client.get("/admin/", follow=False)
        self.assertIn(response.status_code, (200, 302))
