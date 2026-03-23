# Plan: Billing app - Plans, API keys, and rate limiting

**Task ID:** 86c8rp2xr
**Branch:** 86c8rp2xr/billing-app
**Status:** IMPLEMENTED

## Summary

Create the `billing` app with Plan, Subscription, and APIKey models. Plans define resource limits (products, posts, pages, API requests). Subscriptions link tenants to plans via Stripe. APIKeys provide external API access with token-based authentication. Rate limiting throttles API requests based on plan limits.

## Steps

1. **Create `billing` app** — models, admin, apps.py, tests
2. **Implement Plan model** — defines available plans with limits:
   - `name` (CharField: starter, pro, business)
   - `stripe_price_id` (CharField, blank) — Stripe Price ID for billing
   - `max_products` (IntegerField, 0=unlimited)
   - `max_posts` (IntegerField, 0=unlimited)
   - `max_pages` (IntegerField, 0=unlimited)
   - `max_users` (IntegerField, 0=unlimited)
   - `max_api_requests_per_month` (IntegerField, 0=unlimited)
   - `price_monthly` (DecimalField) — display price
   - `active` (BooleanField)
3. **Implement Subscription model** — links tenant to plan:
   - `tenant` (OneToOneField to Tenant)
   - `plan` (FK to Plan)
   - `stripe_customer_id` (CharField, blank)
   - `stripe_subscription_id` (CharField, blank)
   - `status` (choices: active, canceled, past_due, trialing)
   - `current_period_end` (DateTimeField, nullable)
4. **Implement APIKey model** — tenant-scoped API keys:
   - `tenant` (FK via TenantMixin)
   - `name` (CharField) — descriptive label
   - `key` (CharField, unique) — auto-generated token
   - `active` (BooleanField, default=True)
   - `last_used_at` (DateTimeField, nullable)
5. **Implement APIKey authentication** — DRF authentication class that validates `Authorization: Bearer <api_key>` header
6. **Implement rate limiting** — DRF throttle class based on tenant's plan `max_api_requests_per_month`
7. **Implement plan limit validation** — utility to check if tenant exceeds plan limits on create operations
8. **Update Tenant model** — change `plan` field from CharField to FK to Plan (migration)
9. **Add billing to INSTALLED_APPS**
10. **Register in admin** — Plan, Subscription, APIKey
11. **Add API endpoints** — Plan list (public), APIKey CRUD, Subscription read
12. **Create and run migrations**
13. **Add tests**

## Files to create/modify

- `backend/billing/__init__.py` (new)
- `backend/billing/apps.py` (new)
- `backend/billing/models.py` — Plan, Subscription, APIKey (new)
- `backend/billing/admin.py` (new)
- `backend/billing/authentication.py` — APIKeyAuthentication (new)
- `backend/billing/throttling.py` — PlanRateThrottle (new)
- `backend/billing/limits.py` — Plan limit validation utility (new)
- `backend/billing/tests/__init__.py` (new)
- `backend/billing/tests/test_models.py` (new)
- `backend/billing/tests/test_authentication.py` (new)
- `backend/billing/tests/test_throttling.py` (new)
- `backend/tenants/models.py` — Tenant.plan FK to Plan
- `backend/config/settings.py` — Add billing to INSTALLED_APPS, add APIKeyAuthentication
- `backend/api/serializers.py` — Add Plan, APIKey, Subscription serializers
- `backend/api/viewsets.py` — Add Plan, APIKey, Subscription viewsets
- `backend/api/urls.py` — Add billing routes

## Dependencies

- `stripe` — Stripe Python SDK (for future webhook/checkout integration, not fully wired yet)

## Risks / Considerations

- Tenant.plan changes from CharField to FK — requires data migration
- APIKey generation uses `secrets.token_urlsafe(32)` for secure tokens
- Rate limiting uses Django cache (default LocMemCache for dev, Redis for prod)
- Stripe integration is model-level only (stripe IDs stored, no webhook handler yet)
- Plan with 0 for a limit means unlimited
- Seed initial plans (starter, pro, business) in a data migration
