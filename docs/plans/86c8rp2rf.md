# Plan: Products app - Category and Product models

**Task ID:** 86c8rp2rf
**Branch:** 86c8rp2rf/products-app
**Status:** IMPLEMENTED

## Summary

Create the `products` app with Category, Product, and ProductImage models. All models use TenantMixin and TimeStampedMixin. ProductImage as a separate model to support multiple images per product.

## Steps

1. **Create `products` app** — models, admin, apps.py
2. **Implement Category model** — using TenantMixin + TimeStampedMixin, fields: name, slug
3. **Implement Product model** — using TenantMixin + TimeStampedMixin, fields: name, slug, category (FK), price, stock, description, active
4. **Implement ProductImage model** — FK to Product, fields: image, alt_text, order, is_cover
5. **Add `products` to INSTALLED_APPS**
6. **Register in admin** — Category with tenant filter, Product with inlines for images, tenant filter
7. **Create and run migrations**
8. **Add tests** — for Category, Product, ProductImage models
9. **Verify** — Django starts, models visible in admin

## Files to create/modify

- `backend/products/__init__.py` — New app (new)
- `backend/products/apps.py` — App config (new)
- `backend/products/models.py` — Category, Product, ProductImage (new)
- `backend/products/admin.py` — Admin registration with inlines (new)
- `backend/products/tests/` — Tests (new)
- `backend/products/migrations/` — Auto-generated (new)
- `backend/config/settings.py` — Add products to INSTALLED_APPS

## Dependencies

- None (Pillow already installed)

## Risks / Considerations

- ProductImage as separate model (not ImageField on Product) to support multiple images per product
- Category slug auto-generated from name (same pattern as Tenant)
- Product slug auto-generated from name
