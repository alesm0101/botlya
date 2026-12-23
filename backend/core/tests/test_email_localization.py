"""Transactional emails are rendered in the recipient's language, with the
SPA's rule: saved `ui_locale`, else the browser's first language, else
English (core.mail.email_language)."""

import re
from types import SimpleNamespace

from axes.utils import reset as axes_reset
from django.core import mail
from django.core.cache import cache
from django.test import RequestFactory, SimpleTestCase, TestCase, override_settings
from django.urls import reverse
from django_otp.oath import totp
from django_otp.plugins.otp_totp.models import TOTPDevice
from rest_framework.test import APIClient

from accounts.emails import sync_primary_email_address
from accounts.models import User
from accounts.tests.test_admin import EMPTY_INLINES, change_data
from core.mail import email_language, render_email
from core.tests.factories import create_user_with_tenant
from tenants.models import Tenant, WorkspaceMembership

ES = {"HTTP_ACCEPT_LANGUAGE": "es-ES,es;q=0.9,en;q=0.8"}


class EmailLanguageTest(SimpleTestCase):
    def setUp(self):
        self.rf = RequestFactory()

    def user(self, ui_locale):
        return SimpleNamespace(ui_locale=ui_locale)

    def test_saved_ui_locale_wins_over_the_browser(self):
        request = self.rf.get("/", HTTP_ACCEPT_LANGUAGE="en-US")
        self.assertEqual(email_language(user=self.user("es"), request=request), "es")

    def test_region_and_case_variants_are_normalized(self):
        for value in ("es-ES", "es_MX", "ES", " es "):
            self.assertEqual(email_language(user=self.user(value)), "es", value)

    def test_unsupported_or_empty_ui_locale_falls_back_to_the_browser(self):
        request = self.rf.get("/", **ES)
        for value in ("", None, "fr", "garbage"):
            self.assertEqual(email_language(user=self.user(value), request=request), "es", value)

    def test_only_the_browsers_first_language_counts_like_the_spa(self):
        # navigator.language is "fr": the SPA shows English, so does the mail.
        request = self.rf.get("/", HTTP_ACCEPT_LANGUAGE="fr-FR,es;q=0.9")
        self.assertEqual(email_language(request=request), "en")

    def test_catalan_browser(self):
        request = self.rf.get("/", HTTP_ACCEPT_LANGUAGE="ca-ES,es;q=0.9")
        self.assertEqual(email_language(request=request), "ca")

    def test_english_when_nothing_is_known(self):
        self.assertEqual(email_language(), "en")
        self.assertEqual(email_language(user=self.user(""), request=self.rf.get("/")), "en")


class RenderEmailTest(SimpleTestCase):
    """Every email template has its Spanish translation compiled (a stale
    django.mo shows up here as English text)."""

    CASES = [
        ("twofa_activation", {"when": "w", "ip": "", "browser": "", "url": "U"},
         "Activa la verificación en dos pasos", "desconocida"),
        ("password_reset", {"reset_url": "U"}, "Restablece tu contraseña", "restablecer tu contraseña"),
        ("email_changed", {"by_admin": True}, "Se ha cambiado el email", "Un administrador"),
        ("email_changed", {"by_admin": False}, "Se ha cambiado el email", "ya no es esta dirección"),
    ]

    def test_spanish_and_english(self):
        for name, ctx, es_subject, es_phrase in self.CASES:
            with self.subTest(name=name, ctx=ctx):
                subject, body = render_email(name, ctx, language="es")
                self.assertIn(es_subject, subject)
                self.assertIn(es_phrase, body)
                en_subject, en_body = render_email(name, ctx, language="en")
                self.assertIn("Botlya", en_subject)
                self.assertNotEqual(subject, en_subject)
                self.assertNotIn(es_phrase, en_body)

    CATALAN_CASES = [
        ("twofa_activation", {"when": "w", "ip": "", "browser": "", "url": "U"},
         "Activa la verificació en dos passos", "desconeguda"),
        ("password_reset", {"reset_url": "U"}, "Restableix la contrasenya", "restablir la contrasenya"),
        ("email_changed", {"by_admin": True}, "S'ha canviat el correu", "Un administrador ha canviat"),
        ("email_changed", {"by_admin": False}, "S'ha canviat el correu", "ja no és aquesta adreça"),
    ]

    def test_catalan(self):
        for name, ctx, ca_subject, ca_phrase in self.CATALAN_CASES:
            with self.subTest(name=name, ctx=ctx):
                subject, body = render_email(name, ctx, language="ca")
                self.assertIn(ca_subject, subject)
                self.assertIn(ca_phrase, body)

    def test_subject_is_one_line_and_urls_are_not_escaped(self):
        subject, body = render_email("password_reset", {"reset_url": "https://x/r?uid=a&token=b"}, language="es")
        self.assertNotIn("\n", subject)
        self.assertIn("https://x/r?uid=a&token=b", body)


@override_settings(EMAIL_SEND_ASYNC=False)
class LocalizedEmailFlowsTest(TestCase):
    def setUp(self):
        axes_reset()
        cache.clear()
        mail.outbox = []

    def test_password_reset_uses_the_saved_language(self):
        User.objects.create_user(email="ana@example.com", password="x", ui_locale="es")
        APIClient().post("/api/auth/forgot-password/", {"email": "ana@example.com"})
        self.assertEqual(len(mail.outbox), 1)
        self.assertIn("Restablece tu contraseña", mail.outbox[0].subject)

    def test_password_reset_without_saved_language_uses_the_browser(self):
        User.objects.create_user(email="ana@example.com", password="x")
        APIClient().post("/api/auth/forgot-password/", {"email": "ana@example.com"}, **ES)
        self.assertIn("Restablece tu contraseña", mail.outbox[0].subject)

    def test_password_reset_defaults_to_english(self):
        User.objects.create_user(email="ana@example.com", password="x")
        APIClient().post("/api/auth/forgot-password/", {"email": "ana@example.com"})
        self.assertEqual(mail.outbox[0].subject, "Reset your Botlya password")

    def test_staff_2fa_activation_mail_in_spanish(self):
        staff = User.objects.create_user(email="staff@example.com", password="testpass123", is_staff=True, ui_locale="es")
        client = APIClient()
        client.force_login(staff)
        client.post("/api/auth/me/2fa/setup/")
        device = TOTPDevice.objects.get(user=staff, confirmed=False)
        code = f"{totp(device.bin_key, step=device.step, t0=device.t0, digits=device.digits):06d}"
        res = client.post(
            "/api/auth/me/2fa/confirm/", {"code": code, "current_password": "testpass123"}, format="json",
        )
        self.assertEqual(res.status_code, 202, res.content)
        message = mail.outbox[-1]
        self.assertIn("Activa la verificación en dos pasos", message.subject)
        self.assertIn("pulsa «Activar»", message.body)
        # The link survives rendering intact.
        self.assertRegex(message.body, re.compile(r"/2fa/activate#token=\S+"))

    def test_self_service_email_change_in_spanish(self):
        from allauth.account.models import EmailConfirmation

        user = User.objects.create_user(email="ana@example.com", password="testpass123", ui_locale="es")
        client = APIClient()
        client.force_login(user)
        client.post("/api/auth/me/email/", {"current_password": "testpass123", "new_email": "nueva@example.com"},
                    format="json")
        confirmation = [m for m in mail.outbox if m.to == ["nueva@example.com"]]
        self.assertEqual(len(confirmation), 1)
        self.assertIn("Confirma tu email", confirmation[0].subject)
        self.assertIn("Para confirmarlo", confirmation[0].body)

        key = EmailConfirmation.objects.get(email_address__user=user).key
        mail.outbox = []
        with self.captureOnCommitCallbacks(execute=True):
            client.post(f"/api/auth/email/confirm/{key}/")
        notice = [m for m in mail.outbox if m.to == ["ana@example.com"]]
        self.assertEqual(len(notice), 1)
        self.assertIn("Se ha cambiado el email", notice[0].subject)
        self.assertIn("ya no es esta dirección", notice[0].body)

    def test_admin_email_change_notice_uses_the_users_language_not_the_admins(self):
        root = User.objects.create_superuser(email="root@example.com", password="x", ui_locale="en")
        user = User.objects.create_user(email="old@example.com", password="x", ui_locale="es")
        sync_primary_email_address(user)
        self.client.force_login(root)
        with self.captureOnCommitCallbacks(execute=True):
            self.client.post(
                reverse("admin:accounts_user_change", args=[user.pk]),
                change_data(user, email="new@example.com") | EMPTY_INLINES,
            )
        notice = [m for m in mail.outbox if m.to == ["old@example.com"]]
        self.assertEqual(len(notice), 1)
        self.assertIn("Un administrador ha cambiado", notice[0].body)

    def _invite(self, inviter_locale, **headers):
        tenant = Tenant.objects.create(name="Acme")
        workspace = tenant.tenants_workspace_set.first()
        owner = create_user_with_tenant(tenant=tenant, is_owner=True, email="owner@example.com", password="x")
        owner.ui_locale = inviter_locale
        owner.save(update_fields=["ui_locale"])
        WorkspaceMembership.objects.get_or_create(user=owner, workspace=workspace, defaults={"role": "admin"})
        client = APIClient()
        client.force_login(owner)
        res = client.post("/api/team/invites/", {
            "email": "newbie@example.com",
            "memberships": [{"workspace_id": str(workspace.id), "role": "editor"}],
        }, format="json", **headers)
        self.assertEqual(res.status_code, 201, res.content)
        return mail.outbox[-1]

    def test_invite_uses_the_inviters_language(self):
        message = self._invite("es")
        self.assertEqual(message.subject, "Te han invitado a unirte a Acme en Botlya")
        self.assertIn("te ha invitado a colaborar en Acme", message.body)

    def test_invite_falls_back_to_the_inviters_browser_then_english(self):
        self.assertIn("Te han invitado", self._invite("", **ES).subject)
        mail.outbox = []
        User.objects.all().delete()
        Tenant.objects.all().delete()
        self.assertEqual(self._invite("").subject, "You've been invited to join Acme on Botlya")


class UpdateLocaleValidationTest(TestCase):
    def setUp(self):
        self.user = User.objects.create_user(email="ana@example.com", password="x")
        self.client = APIClient()
        self.client.force_login(self.user)

    def test_supported_language_is_saved(self):
        res = self.client.patch("/api/auth/locale/", {"ui_locale": "es"}, format="json")
        self.assertEqual(res.status_code, 200, res.content)
        self.user.refresh_from_db()
        self.assertEqual(self.user.ui_locale, "es")

    def test_catalan_is_saved(self):
        res = self.client.patch("/api/auth/locale/", {"ui_locale": "ca"}, format="json")
        self.assertEqual(res.status_code, 200, res.content)
        self.user.refresh_from_db()
        self.assertEqual(self.user.ui_locale, "ca")

    def test_unsupported_values_are_rejected(self):
        for value in ("fr", "", "es-ES", 5, None):
            res = self.client.patch("/api/auth/locale/", {"ui_locale": value}, format="json")
            self.assertEqual(res.status_code, 400, value)
            self.assertEqual(res.data["code"], "invalid_locale")
        self.user.refresh_from_db()
        self.assertEqual(self.user.ui_locale, "")
