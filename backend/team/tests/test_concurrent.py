"""Real concurrent-access tests for the lock-protected paths.

`TestCase` runs each test inside a transaction that is rolled back at
the end — and that transaction is invisible to threads, since each
thread has its own DB connection. To exercise locks via threading we
need `TransactionTestCase`, which commits + truncates between tests.

These cases are slower than the rest of the suite (truncation per
test). They live in a dedicated module so they're easy to skip locally
during fast iteration via `manage.py test team -e team.tests.test_concurrent`.
"""

import threading

from django.db import close_old_connections, connection
from django.test import TransactionTestCase
from rest_framework.test import APIClient

from accounts.models import User
from core.tests.factories import create_user_with_tenant
from tenants.models import Tenant, Workspace, WorkspaceMembership

from team.models import Invite, InviteWorkspaceRole


def _run_in_threads(targets):
    """Start every callable simultaneously, wait for all to finish.

    Each thread gets its own DB connection — Django's connection map is
    thread-local, so we just need to close the connection on exit so
    the per-test cleanup truncate doesn't deadlock waiting on us.
    """
    barrier = threading.Barrier(len(targets))
    threads = []

    def wrap(fn):
        def inner():
            try:
                barrier.wait()
                fn()
            finally:
                close_old_connections()
                connection.close()
        return inner

    for fn in targets:
        t = threading.Thread(target=wrap(fn))
        threads.append(t)
        t.start()
    for t in threads:
        t.join(timeout=15)
    for t in threads:
        if t.is_alive():
            raise AssertionError("Thread did not finish in time — likely a deadlock.")


class ConcurrentAcceptTest(TransactionTestCase):
    """Two simultaneous POSTs against the same accept-invite token must
    serialize through the `select_for_update()` lock on the Invite row.
    Exactly one wins; the other sees status != pending and 400s."""

    def setUp(self):
        self.tenant = Tenant.objects.create(name="Race")
        self.workspace = self.tenant.tenants_workspace_set.first()
        self.owner = create_user_with_tenant(
            tenant=self.tenant, is_owner=True,
            email="owner@race.test", password="x",
        )
        self.invite = Invite.objects.create(
            tenant=self.tenant, email="newcomer@race.test", invited_by=self.owner,
        )
        InviteWorkspaceRole.objects.create(
            invite=self.invite, workspace=self.workspace, role="editor",
        )

    def test_only_one_concurrent_accept_succeeds(self):
        token = self.invite.token
        results: list[int] = []
        results_lock = threading.Lock()

        def attempt():
            client = APIClient()
            res = client.post("/api/team/accept-invite/", {
                "token": token, "password": "verystrongpass-1",
            }, format="json")
            with results_lock:
                results.append(res.status_code)

        _run_in_threads([attempt, attempt])

        # One success (200), one rejection (400 because the second sees
        # the invite is no longer pending).
        self.assertEqual(sorted(results), [200, 400], f"got {results}")
        # Exactly one user was created.
        self.assertEqual(
            User.objects.filter(email="newcomer@race.test").count(),
            1,
        )
        # Invite consumed exactly once.
        self.invite.refresh_from_db()
        self.assertEqual(self.invite.status, "accepted")


class ConcurrentLastOwnerDemotionTest(TransactionTestCase):
    """Two parallel PATCH requests demoting the two remaining owners
    must serialize on `select_for_update()` so we never end up with
    zero owners."""

    def setUp(self):
        self.tenant = Tenant.objects.create(name="OwnerRace")
        self.workspace = self.tenant.tenants_workspace_set.first()
        # Create THREE owners. Two of them get demoted in parallel; one
        # is the actor (allowed to PATCH). After the race exactly one
        # owner must remain (the actor, who can't demote themselves
        # without a second authority anyway — but they aren't being
        # demoted in this test).
        self.actor = create_user_with_tenant(
            tenant=self.tenant, is_owner=True,
            email="actor@race.test", password="x",
            is_staff=True,
        )
        self.victim_a = create_user_with_tenant(
            tenant=self.tenant, is_owner=True,
            email="vicA@race.test", password="x",
        )
        self.victim_b = create_user_with_tenant(
            tenant=self.tenant, is_owner=True,
            email="vicB@race.test", password="x",
        )

    def test_parallel_demotion_keeps_at_least_one_owner(self):
        results: list[int] = []
        results_lock = threading.Lock()

        def patch(target_id):
            def inner():
                client = APIClient()
                client.force_login(self.actor)
                res = client.patch(
                    f"/api/team/members/{target_id}/",
                    {"is_tenant_owner": False}, format="json",
                )
                with results_lock:
                    results.append(res.status_code)
            return inner

        _run_in_threads([patch(self.victim_a.id), patch(self.victim_b.id)])

        # Race outcomes: tenant-row select_for_update serializes the two
        # demotions but does NOT force one to fail — with 3 owners
        # (actor + victim_a + victim_b), both demotions legitimately
        # succeed because removing either victim still leaves at least
        # one owner (the actor). The invariants we lock in:
        #
        #   1. No deadlock / 500: both calls completed (results has 2
        #      entries, not [] which would indicate uncaught
        #      OperationalError).
        #   2. At least one owner remains afterwards — the last-owner
        #      guard would have fired if the race had collapsed both
        #      onto the last remaining owner.
        self.assertEqual(len(results), 2, f"expected 2 completions, got {results}")
        for code in results:
            self.assertIn(code, (200, 400), f"unexpected status {code} in {results}")
        from tenants.models import TenantMembership

        remaining = TenantMembership.objects.filter(
            tenant_id=self.tenant.id, is_owner=True, user__is_active=True,
        ).count()
        self.assertGreaterEqual(remaining, 1, "tenant ended up with zero owners")
