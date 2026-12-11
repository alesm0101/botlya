import base64
from datetime import timedelta

from allauth.account.models import EmailAddress
from django.core.cache import cache
from django.test import TestCase, override_settings
from django.utils import timezone
from django_otp.plugins.otp_totp.models import TOTPDevice
from rest_framework.test import APIClient

from accounts.models import User
from core.tests.factories import create_user_with_tenant
from tenants.models import Tenant, Workspace, WorkspaceMembership

from team.models import Invite, InviteWorkspaceRole


class _Base(TestCase):
    def setUp(self):
        # DRF's SimpleRateThrottle stores hits in the default cache; in
        # tests that cache persists across cases within the same process,
        # so a burst test poisons subsequent ones. Clear it.
        cache.clear()
        self.client = APIClient()
        self.tenant = Tenant.objects.create(name="Acme")
        self.workspace = self.tenant.tenants_workspace_set.first()
        self.workspace_2 = Workspace.objects.create(tenant=self.tenant, name="Second")
        self.owner = create_user_with_tenant(
            tenant=self.tenant, is_owner=True,
            email="owner@example.com", password="x",
        )

    def make_invite(self, email="newbie@example.com", **kwargs):
        invite = Invite.objects.create(
            tenant=self.tenant, email=email, invited_by=self.owner, **kwargs,
        )
        InviteWorkspaceRole.objects.create(
            invite=invite, workspace=self.workspace, role="editor",
        )
        return invite


class AcceptHappyPathTest(_Base):
    def test_new_user_accepts_creates_user_and_memberships(self):
        invite = self.make_invite()
        res = self.client.post("/api/team/accept-invite/", {
            "token": invite.token,
            "first_name": "Newbie",
            "password": "verystrongpass-1",
        }, format="json")
        self.assertEqual(res.status_code, 200, res.content)
        self.assertEqual(res.data["user"]["email"], "newbie@example.com")
        # User was created with the right tenant.
        user = User.objects.get(email="newbie@example.com")
        self.assertEqual(user.tenant_id, self.tenant.id)
        self.assertFalse(user.is_tenant_owner)
        # Membership created.
        self.assertTrue(
            WorkspaceMembership.objects.filter(
                user=user, workspace=self.workspace, role="editor",
            ).exists()
        )
        # Email is verified.
        ea = EmailAddress.objects.get(user=user, email="newbie@example.com")
        self.assertTrue(ea.verified)
        self.assertTrue(ea.primary)
        # Invite marked accepted.
        invite.refresh_from_db()
        self.assertEqual(invite.status, "accepted")
        self.assertIsNotNone(invite.accepted_at)

    def test_invite_with_owner_flag_promotes(self):
        invite = self.make_invite(email="boss@example.com", is_tenant_owner=True)
        res = self.client.post("/api/team/accept-invite/", {
            "token": invite.token, "password": "verystrongpass-1",
        }, format="json")
        self.assertEqual(res.status_code, 200, res.content)
        user = User.objects.get(email="boss@example.com")
        self.assertTrue(user.is_tenant_owner)


class AcceptPasswordValidationTest(_Base):
    def test_weak_password_rejected(self):
        invite = self.make_invite()
        res = self.client.post("/api/team/accept-invite/", {
            "token": invite.token, "password": "abc",
        }, format="json")
        self.assertEqual(res.status_code, 400)
        self.assertIn("password", res.data)
        # User was not created — the entire transaction rolled back.
        self.assertFalse(User.objects.filter(email="newbie@example.com").exists())
        # Invite is still pending — not consumed by a failed attempt.
        invite.refresh_from_db()
        self.assertEqual(invite.status, "pending")

    def test_numeric_only_password_rejected(self):
        invite = self.make_invite()
        res = self.client.post("/api/team/accept-invite/", {
            "token": invite.token, "password": "12345678",
        }, format="json")
        self.assertEqual(res.status_code, 400)
        self.assertIn("password", res.data)


class AcceptExistingUserTest(_Base):
    """An invite for an existing email requires the recipient to be
    authenticated as that user. This prevents a leaked invite link from
    auto-logging-in someone else under that account."""

    def test_anonymous_existing_user_returns_401_with_requires_login(self):
        existing = User.objects.create_user(  # noqa: F841
            email="loner@example.com", password="x",
        )
        invite = self.make_invite(email="loner@example.com")
        res = self.client.post("/api/team/accept-invite/", {
            "token": invite.token,
        }, format="json")
        self.assertEqual(res.status_code, 401, res.content)
        self.assertTrue(res.data.get("requires_login"))
        self.assertEqual(res.data.get("email"), "loner@example.com")
        # Invite is NOT consumed.
        invite.refresh_from_db()
        self.assertEqual(invite.status, "pending")

    def test_logged_in_as_invited_user_links_in(self):
        existing = User.objects.create_user(
            email="loner@example.com", password="x",
        )
        # Loner is not in any tenant. Sign them in.
        self.client.force_login(existing)
        invite = self.make_invite(email="loner@example.com")
        res = self.client.post("/api/team/accept-invite/", {
            "token": invite.token,
        }, format="json")
        self.assertEqual(res.status_code, 200, res.content)
        existing.refresh_from_db()
        self.assertEqual(existing.tenant_id, self.tenant.id)
        self.assertTrue(
            WorkspaceMembership.objects.filter(
                user=existing, workspace=self.workspace, role="editor",
            ).exists()
        )

    def test_logged_in_as_different_user_returns_403_wrong_user(self):
        existing = User.objects.create_user(
            email="loner@example.com", password="x",
        )
        other = create_user_with_tenant(
            tenant=self.tenant,
            email="other@example.com", password="x",
        )
        self.client.force_login(other)
        invite = self.make_invite(email="loner@example.com")
        res = self.client.post("/api/team/accept-invite/", {
            "token": invite.token,
        }, format="json")
        self.assertEqual(res.status_code, 403, res.content)
        self.assertTrue(res.data.get("wrong_user"))
        # Loner is unchanged; no spurious membership.
        existing.refresh_from_db()
        self.assertIsNone(existing.tenant_id)
        self.assertFalse(WorkspaceMembership.objects.filter(user=existing).exists())

    def test_inactive_existing_user_cannot_accept(self):
        """An inactive existing user can't authenticate. Django's auth
        backend (`ModelBackend.get_user`) returns AnonymousUser for any
        inactive id in the session, so request.user is anonymous and
        the endpoint returns 401 requires_login. The invite is NOT
        consumed and no membership is created. Pinned to 401 — if
        production behavior ever flips to 403, this regresses loud."""
        existing = User.objects.create_user(
            email="loner@example.com", password="x",
        )
        existing.is_active = False
        existing.save(update_fields=["is_active"])
        self.client.force_login(existing)
        invite = self.make_invite(email="loner@example.com")
        res = self.client.post("/api/team/accept-invite/", {
            "token": invite.token,
        }, format="json")
        self.assertEqual(res.status_code, 401, res.content)
        self.assertTrue(res.data.get("requires_login"))
        self.assertFalse(WorkspaceMembership.objects.filter(user=existing).exists())
        invite.refresh_from_db()
        self.assertEqual(invite.status, "pending")

    def test_existing_user_in_other_tenant_can_join_second_tenant(self):
        """Post 86c9qg28d: the same email may belong to multiple tenants via
        separate `TenantMembership` rows. Joining a second tenant succeeds
        and creates a new membership; the original tenant is preserved."""
        from tenants.models import TenantMembership

        other_tenant = Tenant.objects.create(name="Other")
        existing = create_user_with_tenant(
            tenant=other_tenant,
            email="busy@example.com", password="x",
        )
        self.client.force_login(existing)
        invite = self.make_invite(email="busy@example.com")
        res = self.client.post("/api/team/accept-invite/", {
            "token": invite.token, "password": "verystrongpass-1",
        }, format="json")
        self.assertEqual(res.status_code, 200, res.content)
        # The user now belongs to BOTH tenants.
        existing_tenants = set(
            TenantMembership.objects.filter(user=existing).values_list("tenant_id", flat=True)
        )
        self.assertEqual(existing_tenants, {other_tenant.id, self.tenant.id})
        # Invariant: the invite was consumed (status flipped to accepted)
        # and is no longer reusable. Re-POSTing the same token must 400.
        invite.refresh_from_db()
        self.assertEqual(invite.status, "accepted")
        self.assertIsNotNone(invite.accepted_at)
        replay = self.client.post("/api/team/accept-invite/", {
            "token": invite.token, "password": "verystrongpass-1",
        }, format="json")
        self.assertEqual(replay.status_code, 400)

    def test_owner_invite_to_second_tenant_sets_is_owner_on_new_membership(self):
        """When `invite.is_tenant_owner=True`, accepting the invite into a
        second tenant must mark the user as owner of THAT tenant only —
        not retroactively promote / demote them in any other tenant."""
        from tenants.models import TenantMembership

        other_tenant = Tenant.objects.create(name="Other")
        existing = create_user_with_tenant(
            tenant=other_tenant,
            email="boss@example.com", password="x",
        )
        # Existing membership in `other_tenant` is a regular member.
        TenantMembership.objects.filter(
            user=existing, tenant=other_tenant,
        ).update(is_owner=False)
        self.client.force_login(existing)
        invite = self.make_invite(email="boss@example.com", is_tenant_owner=True)
        res = self.client.post("/api/team/accept-invite/", {
            "token": invite.token, "password": "verystrongpass-1",
        }, format="json")
        self.assertEqual(res.status_code, 200, res.content)
        # Owner of self.tenant, regular member of other_tenant — no spillover.
        self.assertTrue(
            TenantMembership.objects.get(user=existing, tenant=self.tenant).is_owner
        )
        self.assertFalse(
            TenantMembership.objects.get(user=existing, tenant=other_tenant).is_owner
        )

    def test_reaccepting_non_owner_invite_preserves_existing_is_owner(self):
        """Never-demote semantics: if the user is already an owner of
        this tenant, re-accepting a regular (non-owner) invite must NOT
        clear `is_owner=True`. Demotion goes through `member_patch`
        which has its own last-owner guard."""
        from tenants.models import TenantMembership

        existing = create_user_with_tenant(
            tenant=self.tenant,
            email="boss@example.com", password="x",
        )
        # Promote to owner of self.tenant directly (skipping member_patch).
        TenantMembership.objects.filter(
            user=existing, tenant=self.tenant,
        ).update(is_owner=True)
        self.client.force_login(existing)
        # The duplicate-invite guard in invites_list_create normally
        # blocks re-inviting a same-tenant member, so we bypass it by
        # creating the invite directly (race scenario: existing pending
        # invite + user got promoted by another admin in between).
        invite = self.make_invite(email="boss@example.com", is_tenant_owner=False)
        res = self.client.post("/api/team/accept-invite/", {
            "token": invite.token, "password": "verystrongpass-1",
        }, format="json")
        self.assertEqual(res.status_code, 200, res.content)
        membership = TenantMembership.objects.get(user=existing, tenant=self.tenant)
        self.assertTrue(
            membership.is_owner,
            "non-owner invite must not demote an existing owner",
        )

    def test_accept_invite_anchors_active_workspace_in_the_new_tenant(self):
        """After accepting an invite to a second tenant, /me must reflect
        that tenant as the active one (active_workspace inside its tenant),
        otherwise the SPA lands in the previous tenant with no visible
        change after the accept."""
        from tenants.models import TenantMembership

        other_tenant = Tenant.objects.create(name="Other")
        other_workspace = other_tenant.tenants_workspace_set.first()
        existing = create_user_with_tenant(
            tenant=other_tenant,
            email="hopper@example.com", password="x",
            active_workspace=other_workspace,
        )
        self.client.force_login(existing)
        invite = self.make_invite(email="hopper@example.com")
        res = self.client.post("/api/team/accept-invite/", {
            "token": invite.token, "password": "verystrongpass-1",
        }, format="json")
        self.assertEqual(res.status_code, 200, res.content)
        existing.refresh_from_db()
        # active_workspace now lives in the newly-joined tenant.
        self.assertEqual(existing.active_workspace.tenant_id, self.tenant.id)
        # And the /me payload returned by accept reflects it.
        self.assertEqual(str(res.data["user"]["tenant_id"]), str(self.tenant.id))
        # Membership in the previous tenant is intentionally preserved.
        self.assertTrue(
            TenantMembership.objects.filter(user=existing, tenant=other_tenant).exists()
        )


class AcceptInactiveTenantTest(_Base):
    """The new 410 + `code: tenant_inactive` guard prevents a stale
    pending invite from provisioning a user inside a tenant that has
    been suspended after the invite was issued."""

    def test_accept_invite_rejects_inactive_tenant(self):
        self.tenant.active = False
        self.tenant.save(update_fields=["active"])
        invite = self.make_invite()
        res = self.client.post("/api/team/accept-invite/", {
            "token": invite.token,
            "password": "verystrongpass-1",
            "first_name": "Newbie",
        }, format="json")
        self.assertEqual(res.status_code, 410, res.content)
        self.assertEqual(res.data.get("code"), "tenant_inactive")
        # Invite stays pending (we didn't consume it).
        invite.refresh_from_db()
        self.assertEqual(invite.status, "pending")
        # No User landed in the inactive tenant.
        self.assertFalse(User.objects.filter(email="newbie@example.com").exists())


class AcceptErrorPathsTest(_Base):
    def test_invalid_token(self):
        res = self.client.post("/api/team/accept-invite/", {
            "token": "garbage", "password": "verystrongpass-1",
        }, format="json")
        self.assertEqual(res.status_code, 400)

    def test_expired_token(self):
        invite = self.make_invite()
        invite.expires_at = timezone.now() - timedelta(days=1)
        invite.save(update_fields=["expires_at"])
        res = self.client.post("/api/team/accept-invite/", {
            "token": invite.token, "password": "verystrongpass-1",
        }, format="json")
        self.assertEqual(res.status_code, 410)
        invite.refresh_from_db()
        self.assertEqual(invite.status, "expired")

    def test_revoked_invite(self):
        invite = self.make_invite()
        invite.status = "revoked"
        invite.save(update_fields=["status"])
        res = self.client.post("/api/team/accept-invite/", {
            "token": invite.token, "password": "verystrongpass-1",
        }, format="json")
        self.assertEqual(res.status_code, 400)

    def test_token_reuse_after_accept(self):
        invite = self.make_invite()
        first = self.client.post("/api/team/accept-invite/", {
            "token": invite.token, "password": "verystrongpass-1",
        }, format="json")
        self.assertEqual(first.status_code, 200)
        second = self.client.post("/api/team/accept-invite/", {
            "token": invite.token, "password": "verystrongpass-1",
        }, format="json")
        self.assertEqual(second.status_code, 400)

    def test_resent_invite_old_token_rejected(self):
        """After a resend (token rotation), the old token must not work."""
        invite = self.make_invite()
        old_token = invite.token
        # Simulate the resend rotation that the resend endpoint performs.
        from team.models import default_invite_expires_at, generate_invite_token
        invite.token = generate_invite_token()
        invite.expires_at = default_invite_expires_at()
        invite.save(update_fields=["token", "expires_at"])

        res = self.client.post("/api/team/accept-invite/", {
            "token": old_token, "password": "verystrongpass-1",
        }, format="json")
        self.assertEqual(res.status_code, 400)


class AcceptTenant2FATest(_Base):
    def test_tenant_require_2fa_returns_setup_challenge(self):
        self.tenant.require_2fa = True
        self.tenant.save(update_fields=["require_2fa"])
        invite = self.make_invite()
        res = self.client.post("/api/team/accept-invite/", {
            "token": invite.token, "password": "verystrongpass-1",
        }, format="json")
        self.assertEqual(res.status_code, 202, res.content)
        self.assertTrue(res.data["requires_2fa_setup"])
        self.assertTrue(res.data["pending_invite"])
        self.assertTrue(res.data["setup_token"])
        # Critical: User is NOT created yet, invite is NOT consumed.
        self.assertFalse(User.objects.filter(email=invite.email).exists())
        invite.refresh_from_db()
        self.assertEqual(invite.status, "pending")

    def test_tenant_require_2fa_with_existing_2fa_completes(self):
        self.tenant.require_2fa = True
        self.tenant.save(update_fields=["require_2fa"])
        existing = User.objects.create_user(
            email="alreadyenrolled@example.com", password="x",
        )
        TOTPDevice.objects.create(user=existing, name="default", confirmed=True)
        self.client.force_login(existing)
        invite = self.make_invite(email="alreadyenrolled@example.com")
        res = self.client.post("/api/team/accept-invite/", {
            "token": invite.token,
        }, format="json")
        self.assertEqual(res.status_code, 200, res.content)
        self.assertIn("user", res.data)


class PendingInvite2FAFlowTest(_Base):
    """Deferred-creation flow: when tenant requires 2FA and the invitee
    is a new user, no DB writes happen until the TOTP code is confirmed.
    Closes the account-preemption gap (a stolen token can no longer
    create the User + consume the invite without completing 2FA)."""

    def setUp(self):
        super().setUp()
        self.tenant.require_2fa = True
        self.tenant.save(update_fields=["require_2fa"])
        self.invite = self.make_invite()

    def _begin(self):
        res = self.client.post("/api/team/accept-invite/", {
            "token": self.invite.token, "password": "verystrongpass-1",
        }, format="json")
        self.assertEqual(res.status_code, 202, res.content)
        return res.data["setup_token"]

    def _setup(self, setup_token):
        res = self.client.post("/api/team/pending-invite/2fa-setup/", {
            "setup_token": setup_token,
        }, format="json")
        self.assertEqual(res.status_code, 200, res.content)
        return res.data["otpauth_uri"]

    @staticmethod
    def _current_code_for_secret_b32(secret_b32_padded: str) -> str:
        """Compute the current TOTP code from the otpauth URI's secret
        field. Only used by tests; mirrors what an authenticator app
        would produce."""
        from binascii import hexlify
        secret_bytes = base64.b32decode(secret_b32_padded)
        secret_hex = hexlify(secret_bytes).decode()
        from team.views import _verify_totp_code  # noqa
        # Simpler: use django_otp.oath directly to produce the code.
        from django_otp.oath import totp as oath_totp
        from binascii import unhexlify
        return f"{oath_totp(unhexlify(secret_hex), step=30, t0=0, digits=6):06d}"

    def _otpauth_to_code(self, otpauth_uri: str) -> str:
        from urllib.parse import parse_qs, urlparse
        params = parse_qs(urlparse(otpauth_uri).query)
        secret = params["secret"][0]
        secret += "=" * ((8 - len(secret) % 8) % 8)  # repad
        return self._current_code_for_secret_b32(secret)

    def test_full_happy_path(self):
        setup_token = self._begin()
        otpauth = self._setup(setup_token)
        code = self._otpauth_to_code(otpauth)
        res = self.client.post("/api/team/pending-invite/2fa-confirm/", {
            "setup_token": setup_token, "code": code,
        }, format="json")
        self.assertEqual(res.status_code, 200, res.content)
        self.assertIn("recovery_codes", res.data)
        self.assertEqual(len(res.data["recovery_codes"]), 10)
        self.assertEqual(res.data["user"]["email"], self.invite.email)
        # Now the User exists, invite is consumed.
        user = User.objects.get(email=self.invite.email)
        self.assertEqual(user.tenant_id, self.tenant.id)
        self.assertTrue(TOTPDevice.objects.filter(user=user, confirmed=True).exists())
        self.invite.refresh_from_db()
        self.assertEqual(self.invite.status, "accepted")
        # User is logged in.
        whoami = self.client.get("/api/auth/me/")
        self.assertEqual(whoami.status_code, 200)

    def test_walk_away_keeps_invite_pending(self):
        """If the invitee starts the flow but never confirms, no User
        is created and the invite stays redeemable. Critical for the
        anti-preemption guarantee."""
        self._begin()
        # Don't call setup or confirm — the cache entry will TTL out.
        # Sanity: nothing in the database.
        self.assertFalse(User.objects.filter(email=self.invite.email).exists())
        self.invite.refresh_from_db()
        self.assertEqual(self.invite.status, "pending")

    def test_wrong_code_does_not_create_user(self):
        setup_token = self._begin()
        self._setup(setup_token)
        res = self.client.post("/api/team/pending-invite/2fa-confirm/", {
            "setup_token": setup_token, "code": "000000",
        }, format="json")
        self.assertEqual(res.status_code, 400)
        self.assertIn("code", res.data)
        # Crucially: still no User, invite still pending.
        self.assertFalse(User.objects.filter(email=self.invite.email).exists())
        self.invite.refresh_from_db()
        self.assertEqual(self.invite.status, "pending")

    def test_too_many_wrong_codes_burns_setup_token(self):
        """After PENDING_INVITE_MAX_TOTP_FAILS wrong codes, the slot is
        invalidated. The legit invitee can re-start the flow from
        /accept-invite; the attacker is locked out.

        Independent of the IP throttle (defense-in-depth). The test
        monkey-patches the throttle to no-op so we can exercise the
        counter without colliding with the 5/min rate."""
        from unittest.mock import patch
        from team.views import PENDING_INVITE_MAX_TOTP_FAILS

        setup_token = self._begin()
        self._setup(setup_token)
        with patch(
            "team.views.PendingInviteConfirmThrottle.allow_request",
            return_value=True,
        ):
            for _ in range(PENDING_INVITE_MAX_TOTP_FAILS - 1):
                res = self.client.post("/api/team/pending-invite/2fa-confirm/", {
                    "setup_token": setup_token, "code": "000000",
                }, format="json")
                self.assertEqual(res.status_code, 400)
                self.assertEqual(res.data.get("code"), "invalid_otp")
            # The cap-th attempt drops the slot.
            res = self.client.post("/api/team/pending-invite/2fa-confirm/", {
                "setup_token": setup_token, "code": "000000",
            }, format="json")
            self.assertEqual(res.status_code, 400)
            self.assertIn("Too many", res.data["detail"])
            self.assertEqual(res.data["code"], "setup_burned")
            # Subsequent attempts (even with the right code) see no
            # cache slot and 400 with "invalid setup token".
            res = self.client.post("/api/team/pending-invite/2fa-confirm/", {
                "setup_token": setup_token, "code": "123456",
            }, format="json")
            self.assertEqual(res.status_code, 400)
        # Critical: the invite is still pending — the legit invitee can
        # restart the entire flow from /accept-invite.
        self.invite.refresh_from_db()
        self.assertEqual(self.invite.status, "pending")
        self.assertFalse(User.objects.filter(email=self.invite.email).exists())

    def test_invalid_setup_token_rejected(self):
        res = self.client.post("/api/team/pending-invite/2fa-setup/", {
            "setup_token": "not-a-real-token",
        }, format="json")
        self.assertEqual(res.status_code, 400)

    def test_confirm_before_setup_rejected(self):
        setup_token = self._begin()
        # Skip setup; confirm directly with anything.
        res = self.client.post("/api/team/pending-invite/2fa-confirm/", {
            "setup_token": setup_token, "code": "123456",
        }, format="json")
        self.assertEqual(res.status_code, 400)
        # The invite must still be pending.
        self.invite.refresh_from_db()
        self.assertEqual(self.invite.status, "pending")

    def test_attacker_cannot_preempt_legitimate_invitee(self):
        """The whole point of this flow: an attacker who somehow gets
        the invite token cannot lock the legit invitee out by simply
        starting the accept flow. As long as the attacker doesn't
        complete TOTP confirm, the invite stays redeemable."""
        # Attacker starts the flow with their chosen password.
        attacker_setup_token = self.client.post("/api/team/accept-invite/", {
            "token": self.invite.token, "password": "attacker-chose-this-1",
        }, format="json").data["setup_token"]
        # Attacker walks away without confirming TOTP.
        # Legitimate invitee can still redeem (a second start is allowed
        # — it overwrites the cache slot with a NEW setup_token, since
        # secrets.token_urlsafe is fresh per call).
        legit_setup_token = self.client.post("/api/team/accept-invite/", {
            "token": self.invite.token, "password": "the-real-password-1",
        }, format="json").data["setup_token"]
        self.assertNotEqual(attacker_setup_token, legit_setup_token)
        # Legit invitee completes the flow.
        otpauth = self._setup(legit_setup_token)
        code = self._otpauth_to_code(otpauth)
        res = self.client.post("/api/team/pending-invite/2fa-confirm/", {
            "setup_token": legit_setup_token, "code": code,
        }, format="json")
        self.assertEqual(res.status_code, 200, res.content)
        # Now the User has the legit password, NOT the attacker's.
        user = User.objects.get(email=self.invite.email)
        self.assertTrue(user.check_password("the-real-password-1"))
        self.assertFalse(user.check_password("attacker-chose-this-1"))
        # The attacker's old setup_token is dead: the invite is now
        # accepted, so even if they somehow guess the old token state,
        # the confirm step re-validates the invite.
        res = self.client.post("/api/team/pending-invite/2fa-setup/", {
            "setup_token": attacker_setup_token,
        }, format="json")
        # Cache entry from the first accept may still exist; verify the
        # confirm path rejects it because the invite is no longer pending.
        if res.status_code == 200:
            otpauth = res.data["otpauth_uri"]
            code = self._otpauth_to_code(otpauth)
            res = self.client.post("/api/team/pending-invite/2fa-confirm/", {
                "setup_token": attacker_setup_token, "code": code,
            }, format="json")
            # Either 400 (invite no longer valid) or 409 (email taken).
            self.assertIn(res.status_code, (400, 409))


class ContinuationFlowTest(_Base):
    """The continuation flow lets the SPA carry a one-shot id through
    the /login bounce instead of the raw token, so the token never
    sits in browser history / Referer / proxy logs of the login page."""

    def test_token_to_continuation_to_accept(self):
        invite = self.make_invite()
        # Exchange token for continuation.
        res = self.client.post("/api/team/invite-continuation/", {
            "token": invite.token,
        }, format="json")
        self.assertEqual(res.status_code, 200, res.content)
        cid = res.data["continuation_id"]
        self.assertTrue(cid)

        # Accept with continuation (no raw token).
        res = self.client.post("/api/team/accept-invite/", {
            "continuation": cid,
            "password": "verystrongpass-1",
        }, format="json")
        self.assertEqual(res.status_code, 200, res.content)

    def test_continuation_is_single_use(self):
        invite = self.make_invite()
        cid = self.client.post("/api/team/invite-continuation/", {
            "token": invite.token,
        }, format="json").data["continuation_id"]
        # First accept consumes it. Roll the test back by aborting the
        # accept (give a missing password so accept short-circuits AFTER
        # the continuation is consumed). Actually: accept_invite consumes
        # the continuation BEFORE any other check, so any second use
        # must fail regardless of the first call's outcome.
        first = self.client.post("/api/team/accept-invite/", {
            "continuation": cid,
            "password": "verystrongpass-1",
        }, format="json")
        self.assertEqual(first.status_code, 200, first.content)
        # Second use of the same continuation must 400.
        second = self.client.post("/api/team/accept-invite/", {
            "continuation": cid,
        }, format="json")
        self.assertEqual(second.status_code, 400)

    def test_invalid_continuation_rejected(self):
        res = self.client.post("/api/team/accept-invite/", {
            "continuation": "garbage-not-in-cache",
        }, format="json")
        self.assertEqual(res.status_code, 400)

    def test_payload_must_have_token_or_continuation(self):
        res = self.client.post("/api/team/accept-invite/", {
            "password": "x",
        }, format="json")
        self.assertEqual(res.status_code, 400)

    def test_payload_cannot_have_both(self):
        invite = self.make_invite()
        res = self.client.post("/api/team/accept-invite/", {
            "token": invite.token, "continuation": "anything",
        }, format="json")
        self.assertEqual(res.status_code, 400)

    def test_continuation_for_invalid_token_rejected(self):
        res = self.client.post("/api/team/invite-continuation/", {
            "token": "nope",
        }, format="json")
        self.assertEqual(res.status_code, 400)


class AcceptInviteThrottleWiredTest(_Base):
    """The throttle is exercised in production; here we just verify
    the view actually advertises the AcceptInviteThrottle class. We
    don't try to drive it from a test, because DRF caches its settings
    at import time and `override_settings` does not retro-apply to the
    throttle scope rates."""
    def test_throttle_class_attached_to_view(self):
        from team.views import AcceptInviteThrottle, accept_invite
        # `accept_invite` is wrapped by drf decorators; the throttle
        # classes live on the view's underlying class via @throttle_classes.
        cls = accept_invite.cls
        self.assertIn(AcceptInviteThrottle, cls.throttle_classes)
        # And our subclass advertises the right scope.
        self.assertEqual(AcceptInviteThrottle.scope, "accept_invite")


class AcceptHijackedSessionTest(_Base):
    def test_any_invite_is_refused_while_impersonating(self):
        invite = self.make_invite(email="loner@example.com")
        loner = User.objects.create_user(email="loner@example.com", password="x")
        self.client.force_login(loner)
        session = self.client.session
        session["hijack_history"] = ["staff-id"]
        session.save()
        res = self.client.post("/api/team/accept-invite/", {"token": invite.token}, format="json")
        self.assertEqual(res.status_code, 403)
        self.assertEqual(res.data["code"], "hijacked_session")
        invite.refresh_from_db()
        self.assertEqual(invite.status, "pending")
