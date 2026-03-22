# Plan: Pages app - hierarchical static pages with block-based content

**Task ID:** 86c8ynr7q
**Branch:** 86c8ynr7q/pages-app
**Status:** IMPLEMENTED

## Summary

Create the `pages` app with Page and PageBlock models. Page provides tenant-scoped hierarchical static pages (unlimited nesting). PageBlock provides a block-based content system where each page has multiple typed blocks (text, image, hero, gallery) with JSON content and optional image uploads.

## Steps

1. **Create `pages` app** — models, admin, apps.py, tests
2. **Implement Page model** — TenantMixin + TimeStampedMixin, fields:
   - `title` (CharField)
   - `slug` (SlugField, auto-generated)
   - `subtitle` (CharField, optional)
   - `parent` (FK to self, SET_NULL, null/blank, related_name="children") — hierarchy
   - `order` (PositiveIntegerField, default=0) — sibling ordering
   - `active` (BooleanField, default=True)
   - `meta_title` (CharField, optional) — SEO
   - `meta_description` (TextField, optional) — SEO
   - unique_together: `["tenant", "parent", "slug"]`
3. **Implement PageBlock model** — TimeStampedMixin, fields:
   - `page` (FK to Page, CASCADE, related_name="blocks")
   - `block_type` (CharField, choices: text/image/hero/gallery)
   - `content` (JSONField, default=dict) — flexible data per block type
   - `image` (ImageField, optional) — for blocks needing an uploaded image
   - `order` (PositiveIntegerField, default=0)
4. **Add `pages` to INSTALLED_APPS**
5. **Register in admin** — Page with tenant/active/parent filters, PageBlock as inline
6. **Create and run migrations**
7. **Add tests** — for Page (hierarchy, slugs, ordering, SEO) and PageBlock (types, content, image, ordering, cascade)

## Files to create/modify

- `backend/pages/__init__.py` (new)
- `backend/pages/apps.py` — App config (new)
- `backend/pages/models.py` — Page, PageBlock (new)
- `backend/pages/admin.py` — Admin with PageBlock inline (new)
- `backend/pages/tests/__init__.py` (new)
- `backend/pages/tests/test_models.py` — Tests (new)
- `backend/pages/migrations/` — Auto-generated (new)
- `backend/config/settings.py` — Add pages to INSTALLED_APPS

## Dependencies

- None

## Risks / Considerations

- Slug unique per tenant + parent (not globally per tenant) — allows same slug under different parents (e.g., `/about/team` and `/services/team`)
- `parent` FK uses SET_NULL so child pages become root pages if parent is deleted
- PageBlock.content is JSONField — schema validation is frontend/API responsibility
- PageBlock.image is optional — only used by image/hero/gallery block types
- Ordering is within siblings (pages) and within blocks per page
