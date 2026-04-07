from axes.utils import reset as axes_reset

from django.contrib.auth.tokens import default_token_generator
from django.core import mail
from django.test import TestCase
from django.utils.encoding import force_bytes
from django.utils.http import urlsafe_base64_encode
from rest_framework import status
from rest_framework.test import APIClient

from accounts.models import User
from tenants.models import Tenant


class AuthAPITest(TestCase):
    def setUp(self):
        axes_reset()
        self.client = APIClient()
        self.tenant = Tenant.objects.create(name="Acme Corp")
        self.user = User.objects.create_user(
            username="test@example.com",
            email="test@example.com",
            password="testpass123",
            first_name="John",
            last_name="Doe",
            tenant=self.tenant,
            role="admin",
        )

    def _login_via_api(self):
        self.client.post("/api/auth/login/", {
            "email": "test@example.com",
            "password": "testpass123",
        })

    def test_login_success(self):
        response = self.client.post("/api/auth/login/", {
            "email": "test@example.com",
            "password": "testpass123",
        })
        self.assertEqual(response.status_code, status.HTTP_200_OK)
        self.assertEqual(response.data["email"], "test@example.com")
        self.assertEqual(response.data["first_name"], "John")

    def test_login_wrong_password(self):
        response = self.client.post("/api/auth/login/", {
            "email": "test@example.com",
            "password": "wrongpass",
        })
        self.assertEqual(response.status_code, status.HTTP_401_UNAUTHORIZED)
        self.assertIn("Invalid", response.data["detail"])

    def test_login_nonexistent_email(self):
        response = self.client.post("/api/auth/login/", {
            "email": "nobody@example.com",
            "password": "testpass123",
        })
        self.assertEqual(response.status_code, status.HTTP_401_UNAUTHORIZED)

    def test_login_missing_fields(self):
        response = self.client.post("/api/auth/login/", {})
        self.assertEqual(response.status_code, status.HTTP_400_BAD_REQUEST)

    def test_me_authenticated(self):
        self._login_via_api()
        response = self.client.get("/api/auth/me/")
        self.assertEqual(response.status_code, status.HTTP_200_OK)
        self.assertEqual(response.data["email"], "test@example.com")
        self.assertEqual(response.data["role"], "admin")

    def test_me_unauthenticated(self):
        response = self.client.get("/api/auth/me/")
        self.assertEqual(response.status_code, status.HTTP_403_FORBIDDEN)

    def test_logout(self):
        self._login_via_api()
        response = self.client.post("/api/auth/logout/")
        self.assertEqual(response.status_code, status.HTTP_200_OK)
        response = self.client.get("/api/auth/me/")
        self.assertEqual(response.status_code, status.HTTP_403_FORBIDDEN)

    def test_csrf_endpoint(self):
        response = self.client.get("/api/auth/csrf/")
        self.assertEqual(response.status_code, status.HTTP_200_OK)
        self.assertIn("csrfToken", response.data)

    def test_brute_force_lockout(self):
        """After 5 failed attempts, the account is locked out."""
        for i in range(5):
            response = self.client.post("/api/auth/login/", {
                "email": "test@example.com",
                "password": "wrongpass",
            })
            self.assertIn(
                response.status_code,
                [status.HTTP_401_UNAUTHORIZED, 429],
                f"Attempt {i+1} unexpected status {response.status_code}",
            )

        # 6th attempt should be locked out
        response = self.client.post("/api/auth/login/", {
            "email": "test@example.com",
            "password": "wrongpass",
        })
        self.assertEqual(response.status_code, 429)

    def test_lockout_blocks_correct_password_too(self):
        """Even with the correct password, locked out user can't login."""
        for _ in range(5):
            self.client.post("/api/auth/login/", {
                "email": "test@example.com",
                "password": "wrongpass",
            })

        response = self.client.post("/api/auth/login/", {
            "email": "test@example.com",
            "password": "testpass123",
        })
        self.assertEqual(response.status_code, 429)

    def test_reset_on_success(self):
        """Successful login resets the failure counter."""
        for _ in range(3):
            self.client.post("/api/auth/login/", {
                "email": "test@example.com",
                "password": "wrongpass",
            })

        # Successful login resets counter
        response = self.client.post("/api/auth/login/", {
            "email": "test@example.com",
            "password": "testpass123",
        })
        self.assertEqual(response.status_code, status.HTTP_200_OK)

        # Can fail again without being locked out
        self.client.post("/api/auth/logout/")
        for _ in range(3):
            response = self.client.post("/api/auth/login/", {
                "email": "test@example.com",
                "password": "wrongpass",
            })
            self.assertEqual(response.status_code, status.HTTP_401_UNAUTHORIZED)


class ForgotPasswordAPITest(TestCase):
    def setUp(self):
        self.client = APIClient()
        self.user = User.objects.create_user(
            username="test@example.com",
            email="test@example.com",
            password="testpass123",
        )

    def test_forgot_password_sends_email(self):
        response = self.client.post("/api/auth/forgot-password/", {
            "email": "test@example.com",
        })
        self.assertEqual(response.status_code, status.HTTP_200_OK)
        self.assertEqual(len(mail.outbox), 1)
        self.assertIn("reset", mail.outbox[0].subject.lower())

    def test_forgot_password_nonexistent_email_still_200(self):
        response = self.client.post("/api/auth/forgot-password/", {
            "email": "nobody@example.com",
        })
        self.assertEqual(response.status_code, status.HTTP_200_OK)
        self.assertEqual(len(mail.outbox), 0)

    def test_forgot_password_missing_email(self):
        response = self.client.post("/api/auth/forgot-password/", {})
        self.assertEqual(response.status_code, status.HTTP_400_BAD_REQUEST)


class ResetPasswordAPITest(TestCase):
    def setUp(self):
        self.client = APIClient()
        self.user = User.objects.create_user(
            username="test@example.com",
            email="test@example.com",
            password="oldpass123",
        )
        self.uid = urlsafe_base64_encode(force_bytes(self.user.pk))
        self.token = default_token_generator.make_token(self.user)

    def test_reset_password_success(self):
        response = self.client.post("/api/auth/reset-password/", {
            "uid": self.uid,
            "token": self.token,
            "new_password": "newpass456",
        })
        self.assertEqual(response.status_code, status.HTTP_200_OK)
        self.user.refresh_from_db()
        self.assertTrue(self.user.check_password("newpass456"))

    def test_reset_password_invalid_token(self):
        response = self.client.post("/api/auth/reset-password/", {
            "uid": self.uid,
            "token": "invalid-token",
            "new_password": "newpass456",
        })
        self.assertEqual(response.status_code, status.HTTP_400_BAD_REQUEST)

    def test_reset_password_invalid_uid(self):
        response = self.client.post("/api/auth/reset-password/", {
            "uid": "invalid",
            "token": self.token,
            "new_password": "newpass456",
        })
        self.assertEqual(response.status_code, status.HTTP_400_BAD_REQUEST)

    def test_reset_password_missing_fields(self):
        response = self.client.post("/api/auth/reset-password/", {})
        self.assertEqual(response.status_code, status.HTTP_400_BAD_REQUEST)

    def test_token_invalid_after_use(self):
        self.client.post("/api/auth/reset-password/", {
            "uid": self.uid,
            "token": self.token,
            "new_password": "newpass456",
        })
        response = self.client.post("/api/auth/reset-password/", {
            "uid": self.uid,
            "token": self.token,
            "new_password": "anotherpass789",
        })
        self.assertEqual(response.status_code, status.HTTP_400_BAD_REQUEST)
