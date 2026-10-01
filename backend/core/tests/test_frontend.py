from django.test import SimpleTestCase, override_settings

from core.checks import frontend_url_uses_https
from core.frontend import frontend_url


class FrontendUrlTest(SimpleTestCase):
    @override_settings(FRONTEND_URL="https://example.com")
    def test_joins_path(self):
        self.assertEqual(frontend_url("/login?x=1"), "https://example.com/login?x=1")

    @override_settings(FRONTEND_URL="https://example.com/app/")
    def test_keeps_path_prefix(self):
        # urljoin would drop "/app".
        self.assertEqual(frontend_url("/login"), "https://example.com/app/login")


class FrontendUrlHttpsCheckTest(SimpleTestCase):
    @override_settings(DEBUG=False, FRONTEND_URL="http://example.com")
    def test_warns_on_http_in_production(self):
        self.assertEqual([w.id for w in frontend_url_uses_https(None)], ["core.E002"])

    @override_settings(DEBUG=False, FRONTEND_URL="https://example.com")
    def test_https_is_fine(self):
        self.assertEqual(frontend_url_uses_https(None), [])

    @override_settings(DEBUG=True, FRONTEND_URL="http://localhost:5173")
    def test_dev_is_fine(self):
        self.assertEqual(frontend_url_uses_https(None), [])


class SendMailQuietlyTest(SimpleTestCase):
    @override_settings(EMAIL_SEND_ASYNC=False)
    def test_failure_is_logged_not_raised(self):
        from unittest.mock import patch

        from core.mail import send_mail_quietly

        with patch("core.mail.send_mail", side_effect=OSError("smtp down")), \
                self.assertLogs("core.mail", level="ERROR"):
            send_mail_quietly(subject="s", message="m", recipient_list=["a@example.com"])


class FrontendUrlValidityCheckTest(SimpleTestCase):
    @override_settings(FRONTEND_URL="example.com")
    def test_rejects_url_without_scheme(self):
        from core.checks import frontend_url_is_valid

        self.assertEqual([e.id for e in frontend_url_is_valid(None)], ["core.E001"])


class ProxySettingsCheckTest(SimpleTestCase):
    def test_warns_when_they_disagree(self):
        from django.conf import settings

        from core.checks import proxy_settings_agree

        rest = {**settings.REST_FRAMEWORK, "NUM_PROXIES": 1}
        with override_settings(REST_FRAMEWORK=rest, TRUST_X_FORWARDED_FOR=False):
            self.assertEqual([w.id for w in proxy_settings_agree(None)], ["core.W002"])
        with override_settings(REST_FRAMEWORK=rest, TRUST_X_FORWARDED_FOR=True):
            self.assertEqual(proxy_settings_agree(None), [])


class AdminRequires2FATest(SimpleTestCase):
    def test_switches_to_otp_admin_site_only_when_required(self):
        from django.contrib.admin import AdminSite
        from django_otp.admin import OTPAdminSite

        from core.admin_site import configure_admin_site

        self.assertNotIsInstance(configure_admin_site(AdminSite(), require_2fa=False), OTPAdminSite)
        self.assertIsInstance(configure_admin_site(AdminSite(), require_2fa=True), OTPAdminSite)

    def test_otp_admin_rejects_unverified_superuser(self):
        from types import SimpleNamespace

        from django.contrib.admin import AdminSite

        from core.admin_site import configure_admin_site

        site = configure_admin_site(AdminSite(), require_2fa=True)
        user = SimpleNamespace(is_active=True, is_staff=True, is_verified=lambda: False)
        self.assertFalse(site.has_permission(SimpleNamespace(user=user)))


class Staff2FARequiresAdmin2FACheckTest(SimpleTestCase):
    def test_error_when_staff_on_and_admin_off(self):
        from core.checks import staff_2fa_requires_admin_2fa

        with override_settings(STAFF_REQUIRE_2FA=True, ADMIN_REQUIRE_2FA=False):
            self.assertEqual([e.id for e in staff_2fa_requires_admin_2fa(None)], ["core.E003"])
        with override_settings(STAFF_REQUIRE_2FA=True, ADMIN_REQUIRE_2FA=True):
            self.assertEqual(staff_2fa_requires_admin_2fa(None), [])


class SharedCacheInProductionCheckTest(SimpleTestCase):
    LOCMEM = {"default": {"BACKEND": "django.core.cache.backends.locmem.LocMemCache"}}
    DBCACHE = {"default": {"BACKEND": "django.core.cache.backends.db.DatabaseCache", "LOCATION": "django_cache"}}

    def _ids(self):
        from core.checks import shared_cache_in_production

        return [e.id for e in shared_cache_in_production(None)]

    def test_locmem_in_production_is_an_error(self):
        with override_settings(DEBUG=False, CACHES=self.LOCMEM):
            self.assertEqual(self._ids(), ["core.E004"])

    def test_shared_cache_or_debug_passes(self):
        for debug, caches in ((False, self.DBCACHE), (True, self.LOCMEM)):
            with self.subTest(debug=debug), override_settings(DEBUG=debug, CACHES=caches):
                self.assertEqual(self._ids(), [])
