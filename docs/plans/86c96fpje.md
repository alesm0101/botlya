# Plan: Add Plan.max_workspaces limit and enforce on workspace creation

**Task ID:** 86c96fpje
**Branch:** 86c96fpje/plan-max-workspaces
**Status:** IMPLEMENTED

## Summary

Most of ticket 03's scope (admin updates, tests, ARCHITECTURE.md) was implemented in ticket 01. The remaining work is to add `max_workspaces` field to the Plan model and enforce the limit when creating workspaces.

## Steps

1. **Add `max_workspaces` field** to `Plan` model in `backend/billing/models.py`
   - `max_workspaces = models.IntegerField(default=0, help_text="0 = unlimited")`

2. **Add workspace limit check** to `billing/limits.py`
   - New function `check_workspace_limit(tenant)` that counts workspaces and checks against plan limit

3. **Enforce limit in Workspace creation** — add check in:
   - `tenants/signals.py` — skip limit check for default workspace (created=True on Tenant)
   - API layer: if there's a workspace creation endpoint in the future, it should call the check
   - For now, the admin `save_model` is the main creation path besides the signal

4. **Update Plan admin** to show `max_workspaces` in list_display

5. **Generate migration** for the new field

6. **Add tests** for workspace limit enforcement

## Files to create/modify

- `backend/billing/models.py` — add max_workspaces to Plan
- `backend/billing/limits.py` — add check_workspace_limit function
- `backend/billing/admin.py` — add max_workspaces to PlanAdmin list_display
- `backend/billing/tests/test_limits.py` — add workspace limit tests
- `backend/billing/migrations/` — new migration

## Dependencies

- None

## Risks / Considerations

- Default workspace signal should NOT enforce limits (every tenant must get at least one workspace)
- Limit check only applies when creating additional workspaces beyond the default
