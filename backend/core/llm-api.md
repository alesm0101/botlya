# Core API

Endpoints owned by the `core` app.

## Audit Log

Append-only audit trail for user-initiated mutations on Pages, Services, Blog (Posts + categories), their translations, and PageBlocks. Wiring is explicit from viewsets — only HTTP-driven actions are recorded.

### Action enum
- `create` — entity created via POST
- `update` — entity modified via PATCH; `metadata.changed_fields` lists modified field names
- `delete` — soft-delete (Page/Service/Translations/Block) or hard-delete (Post/PostCategory)
- `restore` — soft-deleted entity restored
- `permanent_delete` — hard-delete via `/permanent/` endpoint (only logged on success; 409 blocked → no log)
- `translate` — auto-translate via `/translate/` endpoint; logged on the parent entity (Page/Service/Post/PageBlock), not on child translation rows

### `GET /api/audit-log/`

List audit log entries scoped to the active workspace.

**Auth:** `IsTenantAdmin` (workspace admin). Non-admin → 403.

**Query params (filters, all optional):**
- `model_name` — exact match (e.g. `Page`, `PageTranslation`, `Service`, `PageBlock`, `Post`, `PostCategory`, `PostTranslation`, `PostCategoryTranslation`)
- `object_id` — exact match on the audited row's UUID
- `user` — user id
- `action` — one of the enum values above
- `since` — ISO 8601 datetime (`timestamp >= since`)
- `until` — ISO 8601 datetime (`timestamp <= until`)

**Response (paginated, 20/page):**
```json
{
  "count": 1,
  "next": null,
  "previous": null,
  "results": [
    {
      "id": "0192e3e5-...",
      "timestamp": "2026-04-29T10:32:14Z",
      "user": { "id": "01928...", "first_name": "Alex", "last_name": null, "username": null, "email": "alex@example.com" },
      "workspace": { "id": "01927...", "name": "Default" },
      "action": "update",
      "model_name": "PageTranslation",
      "object_id": "abc123",
      "object_repr": "Home [en]",
      "metadata": { "changed_fields": ["title", "description"] }
    }
  ]
}
```

`user` is `null` when the actor was deleted or the action had no user. Its
name fields are trimmed, with blank values returned as `null`; clients
display full name → username → email (see `frontend/src/shared/lib/user.ts`).
Rows written from the Django admin carry `metadata.source = "admin"`; an
admin email change also records `metadata.email_change = {from, to}`.

### `GET /api/audit-log/<uuid>/`

Retrieve a single entry by id. Same auth and shape as the list endpoint.

### Notes

- **Immutability:** there are no POST/PATCH/DELETE methods. Django admin is also read-only (overrides `has_add/change/delete_permission` to return False). Use `purge_deleted` only for the audited rows themselves; audit logs are never purged automatically.
- **Survives hard-delete:** `object_repr` is captured at write-time, and FKs to `user` / `workspace` use `SET_NULL` — entries remain readable after the audited row is hard-deleted.
- **Translate metadata:** `{ target_locale, source_locale, via: "deepl" | "skip", blocks_translated?: N }` (`blocks_translated` only on Page entries).
- **Out of scope:** Products, Categories (products), ServiceCategory translate, Bookings, Workspaces, Memberships, Billing.
