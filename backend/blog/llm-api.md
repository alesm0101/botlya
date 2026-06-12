# Blog API Reference

> Last updated: 2026-03-23

## Post Categories

### GET /api/blog/categories/
- Auth: IsTenantViewer
- Response 200: `{count, next, previous, results: [{id, name, slug, created_at, updated_at}]}`
- Response 403: `{"detail": "You do not have permission to perform this action."}` or `{"detail": "You must belong to a tenant to access this resource."}`
- Notes: Paginated. Filtered by tenant.

### POST /api/blog/categories/
- Auth: IsTenantEditor
- Request: `{name}`
- Response 201: `{id, name, slug, created_at, updated_at}`
- Response 400: `{"name": ["This field is required."]}`
- Response 403: `{"detail": "You do not have permission to perform this action."}`
- Notes: `slug` auto-generated from name. `tenant` auto-set.

### GET /api/blog/categories/:id/
- Auth: IsTenantViewer
- Response 200: `{id, name, slug, created_at, updated_at}`
- Response 403: `{"detail": "You do not have permission to perform this action."}`
- Response 404: `{"detail": "Not found."}`

### PUT/PATCH /api/blog/categories/:id/
- Auth: IsTenantEditor
- Request: `{name}`
- Response 200: Same as GET
- Response 400: `{"name": ["This field is required."]}`
- Response 403: `{"detail": "You do not have permission to perform this action."}`
- Response 404: `{"detail": "Not found."}`

### DELETE /api/blog/categories/:id/
- Auth: IsTenantAdmin
- Response 204: No content (hard delete — categories have no trash)
- Response 409: `{code: "category_in_use", details: {count}}` — the category still has posts (live or trashed) assigned; reassign or delete them first.
- Response 403: `{"detail": "You do not have permission to perform this action."}`
- Response 404: `{"detail": "Not found."}`

---

## Posts

### GET /api/blog/posts/
- Auth: IsTenantViewer
- Response 200: `{count, next, previous, results: [{id, category, author, author_username, title, slug, content, excerpt, featured, status, published_at, created_at, updated_at}]}`
- Response 403: `{"detail": "You do not have permission to perform this action."}` or `{"detail": "You must belong to a tenant to access this resource."}`
- Notes: Paginated. Filtered by tenant. Ordered by `-published_at`.

### POST /api/blog/posts/
- Auth: IsTenantEditor
- Request: `{category?, title, content, excerpt?, featured?, status?, published_at?}`
- Response 201: `{id, category, author, author_username, title, slug, content, excerpt, featured, status, published_at, created_at, updated_at}`
- Response 400: `{"title": ["This field is required."], "content": ["This field is required."]}`
- Response 403: `{"detail": "You do not have permission to perform this action."}`
- Notes: `slug` auto-generated from title. `tenant` auto-set. `author` auto-set to current user. `status` defaults to "draft". `featured` defaults to false.

### GET /api/blog/posts/:id/
- Auth: IsTenantViewer
- Response 200: Same as list item
- Response 403: `{"detail": "You do not have permission to perform this action."}`
- Response 404: `{"detail": "Not found."}`

### PUT/PATCH /api/blog/posts/:id/
- Auth: IsTenantEditor
- Request: `{category?, title?, content?, excerpt?, featured?, status?, published_at?}`
- Response 200: Same as GET
- Response 400: `{"field": ["Error message."]}`
- Response 403: `{"detail": "You do not have permission to perform this action."}`
- Response 404: `{"detail": "Not found."}`
- Notes: `author` is read-only, cannot be changed.

### DELETE /api/blog/posts/:id/
- Auth: IsTenantAdmin
- Response 204: No content. Soft delete — sets `deleted_at` and cascades to translations atomically; excluded from default queries, visible via the trash endpoint.
- Response 403: `{"detail": "You do not have permission to perform this action."}`
- Response 404: `{"detail": "Not found."}`

### GET /api/blog/posts/trash/
- Auth: IsTenantViewer
- Response 200: list of soft-deleted posts for the active workspace, ordered by `deleted_at DESC`.

### POST /api/blog/posts/:id/restore/
- Auth: IsTenantAdmin
- Request: `{override?: bool}` (default false)
- Response 200: post object. Clears `deleted_at` and cascades the restore to its translations.
- Response 409 `{code: "slug_conflict", conflicts: [{locale, slug, held_by}]}`: a translation slug was reused by live content while in the trash. Retry with `override: true` to auto-suffix the restored post's conflicting slugs; the live content keeps its URL.
- Response 404: not found or not soft-deleted.

### DELETE /api/blog/posts/:id/permanent/
- Auth: IsTenantAdmin
- Response 204: real hard-delete. Only callable on a post that is already soft-deleted. FK CASCADE removes translations.
- Response 404: not found or not soft-deleted.

### Post translations lifecycle
- `DELETE /api/blog/posts/:post_id/translations/:locale/` — Auth IsTenantAdmin. Soft delete (slug released; same locale/slug recreatable afterwards). 400 when targeting the workspace `default_locale` translation.
- `GET /api/blog/posts/:post_id/translations/trash/` — Auth IsTenantViewer. Soft-deleted translations of a LIVE post.
- `POST /api/blog/posts/:post_id/translations/:locale/restore/` — Auth IsTenantAdmin (restore mirrors delete authority). Body `{override?: bool}`. 409 `locale_conflict` (no override) when a live row exists for the locale; 409 `slug_conflict` + retry with `override: true` re-slugs the restored row.

---

## Custom Actions

### GET /api/blog/posts/featured/
- Auth: IsTenantViewer
- Response 200: `{count, next, previous, results: [Post]}`
- Response 403: `{"detail": "You do not have permission to perform this action."}`
- Notes: Paginated. Returns only posts with `status=published` AND `featured=true`.

### GET /api/blog/posts/latest/
- Auth: IsTenantViewer
- Response 200: `[Post]` (max 10)
- Response 403: `{"detail": "You do not have permission to perform this action."}`
- Notes: NOT paginated. Returns latest 10 posts with `status=published`, ordered by `-published_at`.
