import environ
from django.test import SimpleTestCase, override_settings

from config.cache import DB_CACHE_MAX_ENTRIES, with_db_cache_ceiling
from core.checks import (
    NON_DELIVERING_EMAIL_BACKENDS,
    admin_url_is_private,
    email_backend_delivers_in_production,
    frontend_host_is_allowed,
)

CONSOLE = "django.core.mail.backends.console.EmailBackend"
LOCMEM = "django.core.mail.backends.locmem.EmailBackend"
SMTP = "django.core.mail.backends.smtp.EmailBackend"


class EmailBackendDeliversCheckTest(SimpleTestCase):
    def _ids(self):
        return [e.id for e in email_backend_delivers_in_production(None)]

    def test_non_delivering_backend_in_production_is_an_error(self):
        for backend in (CONSOLE, LOCMEM):
            with self.subTest(backend=backend), override_settings(DEBUG=False, EMAIL_BACKEND=backend):
                self.assertEqual(self._ids(), ["core.E005"])

    def test_smtp_in_production_passes(self):
        with override_settings(DEBUG=False, EMAIL_BACKEND=SMTP):
            self.assertEqual(self._ids(), [])

    def test_console_in_dev_passes(self):
        with override_settings(DEBUG=True, EMAIL_BACKEND=CONSOLE):
            self.assertEqual(self._ids(), [])

    def test_registered_as_deploy_check(self):
        from django.core.checks import registry

        self.assertIn(email_backend_delivers_in_production, registry.registry.get_checks(include_deployment_checks=True))
        self.assertNotIn(email_backend_delivers_in_production, registry.registry.get_checks(include_deployment_checks=False))


class EmailBackendVariantsTest(SimpleTestCase):
    def test_every_non_delivering_backend_is_an_error(self):
        for backend in NON_DELIVERING_EMAIL_BACKENDS:
            with self.subTest(backend=backend), override_settings(DEBUG=False, EMAIL_BACKEND=backend):
                self.assertEqual([e.id for e in email_backend_delivers_in_production(None)], ["core.E005"])


class AdminUrlIsPrivateCheckTest(SimpleTestCase):
    def _ids(self, slug, debug=False):
        with override_settings(DEBUG=debug, DJANGO_ADMIN_URL=slug):
            return [e.id for e in admin_url_is_private(None)]

    def test_default_placeholder_or_malformed_slug_is_an_error(self):
        for slug in ("admin/", "CHANGE_ME/", "short-slug/", "staff-abcdefghijkl", "a/b-cdefghijklmn/", "staff.abcdefghijk/", ""):
            with self.subTest(slug=slug):
                self.assertEqual(self._ids(slug), ["core.E006"])

    def test_long_random_slug_passes(self):
        self.assertEqual(self._ids("staff-x7Qp2Lm9Kd4Rt8Vz/"), [])

    def test_dev_is_exempt(self):
        self.assertEqual(self._ids("admin/", debug=True), [])


class FrontendHostIsAllowedCheckTest(SimpleTestCase):
    def _ids(self, url, hosts, debug=False):
        with override_settings(DEBUG=debug, FRONTEND_URL=url, ALLOWED_HOSTS=hosts):
            return [e.id for e in frontend_host_is_allowed(None)]

    def test_host_not_allowed_is_an_error(self):
        self.assertEqual(self._ids("https://botlya.com", ["api.botlya.com"]), ["core.E007"])

    def test_allowed_host_passes(self):
        self.assertEqual(self._ids("https://botlya.com", ["botlya.com"]), [])
        self.assertEqual(self._ids("https://app.botlya.com", [".botlya.com"]), [])

    def test_dev_is_exempt(self):
        self.assertEqual(self._ids("https://botlya.com", ["localhost"], debug=True), [])


class DatabaseCacheMaxEntriesTest(SimpleTestCase):
    def _config(self, url):
        return with_db_cache_ceiling(environ.Env().cache_url_config(url))

    def test_default_is_raised(self):
        self.assertEqual(self._config("dbcache://django_cache")["OPTIONS"]["MAX_ENTRIES"], DB_CACHE_MAX_ENTRIES)

    def test_explicit_value_wins(self):
        self.assertEqual(self._config("dbcache://django_cache?MAX_ENTRIES=5000")["OPTIONS"]["MAX_ENTRIES"], 5000)

    def test_other_backends_untouched(self):
        self.assertNotIn("OPTIONS", self._config("locmemcache://"))
