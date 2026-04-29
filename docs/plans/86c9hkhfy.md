# Plan: Audit log for entity lifecycle operations

**Task ID:** 86c9hkhfy
**Branch:** `86c9hkhfy/audit-log`
**Status:** IMPLEMENTED

## Summary

Track who-did-what-and-when on Pages, Services, Blog (Posts + PostCategories), their translations, and PageBlocks. Immutable audit trail that survives `purge_deleted` (capture `str(instance)` at write-time, not via FK). Wiring is **explicit from viewsets** (not signals) so only user-initiated actions are recorded — no spurious entries from migrations, shell, or tests.

The `translate` flow gets its own `action="translate"` enum value (one log entry per parent entity, with target/source locale + provider in metadata — does not log each PageBlockTranslation child individually).

REST endpoint `/api/audit-log/` exposes the trail to admins. Django admin registers it as read-only. Frontend "History tab" is split into a follow-up (kept out of scope here).

## Steps

### 1. Model + migration (`core/models.py`)

`core` does not yet have a `models.py` — currently it only has mixins, viewsets, permissions, etc. Create `backend/core/models.py` with the new `AuditLog` model. Need to:

- Add `core` to `INSTALLED_APPS` if not already (it is — `apps.py` exists).
- Generate `0001_initial` migration for the new app's models.

Model:

```python
class AuditLog(models.Model):
    ACTION_CHOICES = [
        ("create", "Create"),
        ("update", "Update"),
        ("delete", "Delete"),                 # soft-delete (or hard for non-soft-delete models)
        ("restore", "Restore"),
        ("permanent_delete", "Permanent delete"),
        ("translate", "Translate"),           # auto-translate via /translate/ endpoint
    ]
    id          = UUIDField(primary_key=True, default=uuid.uuid4, editable=False)
    user        = ForeignKey(settings.AUTH_USER_MODEL, null=True, on_delete=SET_NULL, related_name="+")
    workspace   = ForeignKey("tenants.Workspace", null=True, on_delete=SET_NULL, related_name="+")
    action      = CharField(max_length=24, choices=ACTION_CHOICES, db_index=True)
    model_name  = CharField(max_length=64, db_index=True)
    object_id   = CharField(max_length=64, db_index=True)
    object_repr = CharField(max_length=255)
    metadata    = JSONField(default=dict, blank=True)
    timestamp   = DateTimeField(auto_now_add=True, db_index=True)

    class Meta:
        ordering = ["-timestamp"]
        indexes = [models.Index(fields=["model_name", "object_id"])]
```

`object_repr` is captured at write time so the row stays readable after the audited entity is hard-deleted by `purge_deleted`.

### 2. Helper (`core/audit.py`)

```python
def log_action(*, user, action, instance, workspace=None, metadata=None):
    AuditLog.objects.create(
        user=user if user and user.is_authenticated else None,
        workspace=workspace or getattr(instance, "workspace", None),
        action=action,
        model_name=type(instance).__name__,
        object_id=str(instance.pk),
        object_repr=str(instance)[:255],
        metadata=metadata or {},
    )
```

### 3. Wire viewsets (`api/viewsets.py`)

Touch the following viewsets — explicit calls, no signals:

**Soft-deletable canonicals (full lifecycle):**
- **`PageViewSet`**: `perform_create`, `perform_update`, `perform_destroy`, `restore`, `permanent`, `translate`.
- **`ServiceViewSet`**: same set.

**Hard-delete canonicals (Blog):**
- **`PostViewSet`**: `perform_create`, `perform_update`, `perform_destroy` (hard — Post is not soft-deletable), `translate`.
- **`PostCategoryViewSet`**: `perform_create`, `perform_update`, `perform_destroy`. (No translate action exposed today.)

**Translation viewsets (subclasses of `NestedTranslationViewSet`):**
- **`PageTranslationViewSet`** + **`ServiceTranslationViewSet`**: override `perform_create` / `perform_update` / `perform_destroy` / `restore` action.
- **`PostTranslationViewSet`** + **`PostCategoryTranslationViewSet`**: same set, minus `restore` (no soft-delete on Blog translations).

**Block viewsets:**
- **`PageBlockViewSet`** + **`PageBlockTranslationViewSet`**: `perform_create` / `perform_update` / `perform_destroy`. The block-level `translate` action also logs (`action="translate"`, `model="PageBlock"`).

**Out of scope** (per ticket scope): Products + Categories (`CategoryViewSet`, `ProductViewSet`, `ProductTranslationViewSet`, `CategoryTranslationViewSet`, `ProductImageViewSet`), `ServiceCategoryViewSet` translate, Bookings, Workspaces, Memberships, Billing.

#### Per-action semantics

- **`create`**: written after `serializer.save()` succeeds in `perform_create`. Metadata empty.
- **`update`**: `perform_update` snapshots `changed_fields` (compare incoming `serializer.validated_data` keys whose value differs from the pre-save instance attribute). Stored under `metadata["changed_fields"]` as a list of field names — no full diff.
- **`destroy`**:
  - Soft-deletable models (Page, Service, PageTranslation, ServiceTranslation, PageBlock, PageBlockTranslation): `action="delete"`.
  - Hard-delete-only models (Post, PostCategory, PostTranslation, PostCategoryTranslation): `action="delete"` (same enum value — the canonical "user deleted this row").
- **`restore`**: only on soft-deletable models. `action="restore"`.
- **`permanent`** (Page/Service): on success, `action="permanent_delete"`. **On 409 blocked: log nothing.**
- **`translate`** (Page, Service, Post, PageBlock): one entry on the parent entity, `action="translate"`, `metadata={"target_locale", "source_locale", "via": "deepl" | "skip", "blocks_translated"?: N}`. Does NOT log the child PageTranslation/PageBlockTranslation creates separately — those happen inside the translate flow and would just be noise.

The `core/audit.py::log_action` helper wraps the create call — each viewset method gets one extra line.

To avoid double-logging in the translate flow, `perform_*_translate` in `api/translate.py` writes directly via `Model.objects.create(...)` (not through the nested viewset's `perform_create`), so PageTranslationViewSet.perform_create's audit hook is never reached during translate. Only the parent viewset's `translate` action logs.

### 4. REST endpoint (`api/viewsets.py` + `api/urls.py`)

`AuditLogViewSet(ReadOnlyModelViewSet)`:
- `permission_classes = [IsTenantAdmin]`
- Workspace-scoped queryset (filter by `request.workspace`; staff can filter via `?workspace=<id>`).
- Filtering via `django_filter`-style `?model_name=`, `?object_id=`, `?user=`, `?action=`, `?since=`, `?until=` — implement with manual `get_queryset` filters (the project doesn't seem to use django-filter; manual is consistent).
- Default DRF pagination.
- Serializer: simple `ModelSerializer` exposing all fields, `user` as username, `workspace` as id+name.

Register in `api/urls.py` under the existing flat router or a new `audit_router`. Path: `/api/audit-log/`.

### 5. Django admin (`core/admin.py`, new)

```python
@admin.register(AuditLog)
class AuditLogAdmin(admin.ModelAdmin):
    list_display = ("timestamp", "user", "workspace", "action", "model_name", "object_repr")
    list_filter = ("action", "model_name", "workspace")
    search_fields = ("object_id", "object_repr", "user__username")
    readonly_fields = ("user", "workspace", "action", "model_name", "object_id", "object_repr", "metadata", "timestamp")
    def has_add_permission(self, request): return False
    def has_change_permission(self, request, obj=None): return False
    def has_delete_permission(self, request, obj=None): return False
```

### 6. Tests (`backend/api/tests/test_audit_log.py`, new)

Cover:
- `log_action` writes a row with the expected fields (smoke test).
- `POST /api/pages/` triggers one `AuditLog` with `action="create"`.
- `PATCH /api/pages/:id/` triggers one with `action="update"` and `metadata.changed_fields` containing the modified field names.
- `DELETE /api/pages/:id/` triggers one with `action="delete"` (soft).
- `POST /api/pages/:id/restore/` triggers one with `action="restore"`.
- `DELETE /api/pages/:id/permanent/` (success) triggers one with `action="permanent_delete"`.
- `DELETE /api/pages/:id/permanent/` (blocked 409) triggers **zero** AuditLog rows.
- 4xx responses (validation errors) trigger zero rows.
- `POST /api/pages/:id/translate/` (success) triggers exactly **one** entry with `action="translate"`, `model_name="Page"`, `metadata={target_locale, source_locale, via, blocks_translated}`. The child PageTranslation/PageBlockTranslation rows created inside the flow do NOT generate their own log entries.
- `POST /api/pages/:id/translate/` (502 translation_failed): zero rows.
- `POST /api/pages/:id/translate/` (409 translation_exists): zero rows.
- Same coverage for Services + their translation viewsets.
- Same coverage for Posts + PostTranslations + PostCategories + PostCategoryTranslations (minus restore — Blog isn't soft-deletable).
- PageBlock create/update/destroy + block-level translate logs entries with `model_name="PageBlock"`.
- `GET /api/audit-log/` returns workspace-scoped rows; non-admin → 403; filters work (`?model_name=`, `?action=translate`, `?since=`, etc.).
- Survives purge: hard-delete a Page row directly, the AuditLog rows referencing it are still queryable and `object_repr` is preserved (FK is `SET_NULL`).

Keep tests focused — one base class with shared fixtures, and per-viewset test methods.

### 7. Architecture decision row

Append a row to `docs/ARCHITECTURE.md`:

> **Audit log for lifecycle events** | New `core.AuditLog` model captures user-initiated mutations on Pages, Services, Blog (Posts + categories), their translations, and PageBlocks. Wiring is explicit from viewsets (not signals) so only HTTP-driven actions are recorded; bulk ops, migrations, and the shell don't write entries. Action enum: `create / update / delete / restore / permanent_delete / translate`. The `translate` action records a single entry on the parent entity (`Page` / `Service` / `Post` / `PageBlock`) with target/source locale and provider in metadata; it does NOT log each child translation row separately. `object_repr` is captured at write-time so rows survive the `purge_deleted` hard delete. Read endpoint at `/api/audit-log/` is admin-only. Frontend "History" tab deferred to a separate ticket. Out of scope: Products, Categories (products), ServiceCategory translate, Bookings, Workspaces, Memberships, Billing.

### 8. API docs (`backend/core/llm-api.md`, new — or extend an existing one)

Document the new `/api/audit-log/` endpoint: methods, filters, auth. Add to `docs/llm-apis.md` index.

### 9. Frontend "History tab" — **OUT OF SCOPE**

Per ticket: split into a follow-up if it grows. We ship the API + admin first. Mention in the PR description.

## Files to create/modify

**New:**
- `backend/core/models.py` — `AuditLog`
- `backend/core/audit.py` — `log_action(...)`
- `backend/core/admin.py` — read-only admin (file likely already exists, may need extending)
- `backend/core/migrations/0001_initial.py` — generated
- `backend/api/tests/test_audit_log.py`
- `backend/core/llm-api.md`

**Modified:**
- `backend/api/viewsets.py` — log_action calls in Page/Service viewsets, NestedTranslationViewSet, PageBlock viewsets; new `AuditLogViewSet`.
- `backend/api/serializers.py` — `AuditLogSerializer`.
- `backend/api/urls.py` — register `audit-log`.
- `docs/ARCHITECTURE.md` — decision row.
- `docs/llm-apis.md` — index entry for core.

## Dependencies

None. Django + DRF already give us everything (UUID, JSONField, ReadOnlyModelViewSet, admin).

## Risks / Considerations

- **Where to put the `update` snapshot:** the safest spot is `perform_update` (override). Snapshot via `model_to_dict(instance, fields=tracked)` before `serializer.save()`, then diff against the saved instance. Need to be careful to only diff fields the serializer actually exposes.
- **NestedTranslationViewSet:** it's shared by Page/Service/Post/Products translations. With Blog now in scope, the audit hooks live in the four subclasses (`PageTranslationViewSet`, `ServiceTranslationViewSet`, `PostTranslationViewSet`, `PostCategoryTranslationViewSet`) — NOT in the base — so Products translations stay un-audited.
- **Tenant isolation on `/api/audit-log/`:** must filter by `request.workspace` to prevent leakage across workspaces in the same tenant.
- **Performance:** `AuditLog.objects.create` is one extra INSERT per audited action. Acceptable. No FK to deleted rows breaks because both `user` and `workspace` are `SET_NULL`, and `object_id` is just a CharField — no real FK.
- **`changed_fields` payload size:** keep it to a list of field names, not full diff blobs. Diff blobs would balloon `metadata` on long descriptions and aren't needed for the stated UX.
- **`get_object_for_update` race:** snapshotting in `perform_update` means we read the current row from `serializer.instance`. That's the same row DRF will overwrite, so the snapshot is consistent within the request's transaction.
- **Auto-translate flow:** the `translate` actions in `PageViewSet`, `ServiceViewSet`, `PostViewSet`, and `PageBlockViewSet` log a single `action="translate"` entry on the parent. The child translation rows created by `perform_*_translate` inside `api/translate.py` are NOT individually audited — those rows are byproducts of the user-visible "translate" action, and logging them separately would inflate the trail by 1 + N (per block) entries per click. The single parent entry's `metadata.blocks_translated` captures the count.
- **Why not `ServiceCategory.translate`?** It exists in the API but the ticket scope is Pages + Services + Blog. Add it later if needed — single line in `ServiceCategoryViewSet.translate`.
