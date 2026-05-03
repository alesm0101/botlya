import uuid

from django.conf import settings
from django.db import models


class AuditLog(models.Model):
    """Append-only audit trail for user-initiated mutations on content models.

    `object_repr` is captured at write-time so the entry stays human-readable
    even after the audited row is hard-deleted by `purge_deleted`. `user` and
    `workspace` use SET_NULL for the same reason.
    """
    ACTION_CHOICES = [
        ("create", "Create"),
        ("update", "Update"),
        ("delete", "Delete"),
        ("restore", "Restore"),
        ("permanent_delete", "Permanent delete"),
        ("translate", "Translate"),
        ("hijack_started", "Hijack started"),
        ("hijack_ended", "Hijack ended"),
    ]

    id = models.UUIDField(primary_key=True, default=uuid.uuid4, editable=False)
    user = models.ForeignKey(
        settings.AUTH_USER_MODEL,
        null=True, blank=True,
        on_delete=models.SET_NULL,
        related_name="+",
    )
    workspace = models.ForeignKey(
        "tenants.Workspace",
        null=True, blank=True,
        on_delete=models.SET_NULL,
        related_name="+",
    )
    action = models.CharField(max_length=24, choices=ACTION_CHOICES, db_index=True)
    model_name = models.CharField(max_length=64, db_index=True)
    object_id = models.CharField(max_length=64, db_index=True)
    object_repr = models.CharField(max_length=255, blank=True)
    metadata = models.JSONField(default=dict, blank=True)
    timestamp = models.DateTimeField(auto_now_add=True, db_index=True)

    class Meta:
        ordering = ["-timestamp"]
        indexes = [
            models.Index(fields=["model_name", "object_id"]),
        ]

    def __str__(self):
        return f"[{self.timestamp:%Y-%m-%d %H:%M}] {self.action} {self.model_name}({self.object_id})"
