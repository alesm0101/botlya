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
- Response 204: No content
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
- Response 204: No content
- Response 403: `{"detail": "You do not have permission to perform this action."}`
- Response 404: `{"detail": "Not found."}`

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
