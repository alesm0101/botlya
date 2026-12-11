from django.test import SimpleTestCase, override_settings

from core.checks import email_backend_delivers_in_production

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
