# Billing API Reference

> Last updated: 2026-03-23

## Plans

### GET /api/billing/plans/
- Auth: AllowAny (public)
- Response 200: `[{id, name, price_monthly, max_products, max_posts, max_pages, max_users, max_api_requests_per_month, active}]`
- Notes: NOT paginated. Only returns active plans.

### GET /api/billing/plans/:id/
- Auth: AllowAny (public)
- Response 200: `{id, name, price_monthly, max_products, max_posts, max_pages, max_users, max_api_requests_per_month, active}`
- Response 404: `{"detail": "Not found."}`

---

## Subscription

### GET /api/billing/subscription/
- Auth: IsTenantViewer (staff sees all)
- Response 200: `{count, next, previous, results: [{id, plan, plan_name, status, stripe_customer_id, stripe_subscription_id, current_period_end, created_at, updated_at}]}`
- Response 403: `{"detail": "You do not have permission to perform this action."}`
- Notes: Read-only. Returns current tenant's subscription. Staff sees all subscriptions.

### GET /api/billing/subscription/:id/
- Auth: IsTenantViewer
- Response 200: `{id, plan, plan_name, status, stripe_customer_id, stripe_subscription_id, current_period_end, created_at, updated_at}`
- Response 403: `{"detail": "You do not have permission to perform this action."}`
- Response 404: `{"detail": "Not found."}`

---

## API Keys

### GET /api/billing/api-keys/
- Auth: IsTenantViewer
- Response 200: `{count, next, previous, results: [{id, name, key, active, last_used_at, created_at, updated_at}]}`
- Response 403: `{"detail": "You do not have permission to perform this action."}` or `{"detail": "You must belong to a tenant to access this resource."}`
- Notes: Paginated. Filtered by tenant.

### POST /api/billing/api-keys/
- Auth: IsTenantEditor
- Request: `{name, active?}`
- Response 201: `{id, name, key, active, last_used_at, created_at, updated_at}`
- Response 400: `{"name": ["This field is required."]}`
- Response 403: `{"detail": "You do not have permission to perform this action."}`
- Notes: `key` auto-generated (secrets.token_urlsafe). `tenant` auto-set.

### GET /api/billing/api-keys/:id/
- Auth: IsTenantViewer
- Response 200: `{id, name, key, active, last_used_at, created_at, updated_at}`
- Response 403: `{"detail": "You do not have permission to perform this action."}`
- Response 404: `{"detail": "Not found."}`

### PATCH /api/billing/api-keys/:id/
- Auth: IsTenantEditor
- Request: `{name?, active?}`
- Response 200: Same as GET
- Response 403: `{"detail": "You do not have permission to perform this action."}`
- Response 404: `{"detail": "Not found."}`

### DELETE /api/billing/api-keys/:id/
- Auth: IsTenantAdmin
- Response 204: No content
- Response 403: `{"detail": "You do not have permission to perform this action."}`
- Response 404: `{"detail": "Not found."}`

---

## API Key Authentication

External clients authenticate using API keys via the `Authorization` header:

```
Authorization: Bearer <api_key>
```

When authenticated via API key:
- `request.tenant` is set to the API key's tenant
- `request.user` is None (no user context)
- The key's `last_used_at` is updated on each request
- Rate limiting applies based on the tenant's subscription plan

## Rate Limiting

API requests are throttled per tenant based on `plan.max_api_requests_per_month`:
- 0 = unlimited
- Applies to all authenticated requests (session + API key)
- Returns 429 Too Many Requests when limit is reached
