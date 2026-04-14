# Plan: Dashboard Home page with stats widgets, quick actions & catch-all 404 redirect

**Task ID:** 86c9afvr3
**Branch:** 86c9afvr3/dashboard-home
**Status:** IMPLEMENTED

## Summary

Implement the Dashboard home page (`/`) following the design in `botlya-dashboard-v2.pen`. The page shows a welcome greeting, 4 stat cards (total products, total pages, published posts, upcoming appointments), a Recent Activity card (static for now), and a Quick Actions card. Also add a catch-all route in the authenticated area that redirects unknown URLs to `/`.

## Steps

### Backend

1. **Create `dashboard` app section inside `api/`** — Since stats is a thin aggregation endpoint across several apps, add a single function-based view in a new module `backend/api/views_dashboard.py` using `@api_view` + `@extend_schema`. Wire it up in `backend/api/urls.py` as `GET /api/dashboard/stats/`.
2. The view returns counts scoped to `request.workspace`:
   - `total_products`: `Product.objects.filter(workspace=request.workspace).count()`
   - `total_pages`: `Page.objects.filter(workspace=request.workspace).count()`
   - `published_posts`: `Post.objects.filter(workspace=request.workspace, status="published").count()`
   - `upcoming_appointments`: `Appointment.objects.filter(workspace=request.workspace, status="confirmed", starts_at__gte=now()).count()`
3. Permission: `IsTenantViewer` (any authenticated tenant member).
4. Write tests in `backend/api/tests/test_dashboard.py` covering: authenticated returns counts, unauthenticated returns 403, workspace isolation (user from workspace A sees only workspace A counts).

### Frontend

5. **Install shadcn `card` component**: `pnpm dlx shadcn@latest add card`.
6. **Create API client**: `frontend/src/lib/dashboard.ts` exporting `DashboardStats` interface and `getDashboardStats()` function using `apiFetch`.
7. **Rewrite `DashboardPage.tsx`** to match the .pen design:
   - Welcome row: `Welcome back, {firstName}` + subtitle
   - 4 stat cards (responsive grid: 1 col mobile, 2 col tablet, 4 col desktop). Each card: icon in a colored rounded square, numeric value (large, bold), label. Use lucide icons: `Package`, `FileText`, `PenLine`, `Calendar`.
   - Skeleton state while loading.
   - Bottom row (2 cols on desktop, stacked on mobile):
     - Recent Activity card (left, flex-1) — static list of 4 sample items with colored dot + text + timestamp. (Marked as "static for now" via comment; can be wired to real data later.)
     - Quick Actions card (right, fixed width on desktop) — 4 buttons: New Product, New Page, New Post, New Service navigating to the respective creation routes.
8. **Add translations** to `en.json` and `es.json` under `dashboard.*`: welcomeBack, welcomeSubtitle, stats.totalProducts, stats.totalPages, stats.publishedPosts, stats.upcomingAppointments, recentActivity.title, quickActions.title, quickActions.newProduct, quickActions.newPage, quickActions.newPost, quickActions.newService.
9. **Add catch-all route** in `frontend/src/router.tsx`: `<Route path="*" element={<Navigate to="/" replace />} />` inside the authenticated `DashboardLayout` block. For the auth area (unauthenticated), the AuthGuard already handles redirects. Also add a top-level catch-all `<Route path="*" element={<Navigate to="/" replace />} />` outside of both areas as a safety net.

## Files to create/modify

**Backend:**
- `backend/api/views_dashboard.py` — NEW: `dashboard_stats_view` function-based view.
- `backend/api/urls.py` — MODIFY: import and register `dashboard/stats/` path.
- `backend/api/tests/test_dashboard.py` — NEW: tests for the stats endpoint.

**Frontend:**
- `frontend/src/components/ui/card.tsx` — NEW (via shadcn CLI).
- `frontend/src/lib/dashboard.ts` — NEW: stats API client.
- `frontend/src/pages/DashboardPage.tsx` — MODIFY: full implementation.
- `frontend/src/router.tsx` — MODIFY: add catch-all redirect.
- `frontend/src/i18n/locales/en.json` — MODIFY: add dashboard keys.
- `frontend/src/i18n/locales/es.json` — MODIFY: add dashboard keys.

**Docs:**
- `docs/plans/86c9afvr3.md` — this plan.
- `backend/api/llm-api.md` — update with the new `/api/dashboard/stats/` endpoint.

## Dependencies

- `card` from shadcn/ui (frontend).
- No new Python packages.

## Risks / Considerations

- Stats endpoint must be scoped to `request.workspace`, not `request.tenant`, because all content models are workspace-scoped (per ARCHITECTURE.md).
- If `request.workspace` is `None` (e.g., superadmin with no workspace), return zeros for all counts instead of an error.
- Recent Activity is kept static to scope the ticket narrowly; a future ticket can introduce an Activity model or aggregate recent create/update events.
- Catch-all route must be last in the routes array; `react-router` v7 uses `Navigate` from `react-router`.
- Quick Action target routes `/products/new`, `/pages/new`, `/blog/posts/new`, `/bookings/services/new` may not all exist yet — for non-existent routes the catch-all will send the user back to `/`. This is acceptable given the feature in this same ticket.
