"""
Resolves PageTemplate blocks by replacing {{variable}} placeholders with
real data from a Product or Category instance.

Usage:
    from pages.template_resolver import resolve_template
    blocks = resolve_template(template, product)
    # Returns a list of dicts with resolved content
"""

import re
from decimal import Decimal

from products.models import Category, Product


def _get_product_context(product: Product) -> dict:
    """Builds the variable context for a product."""
    cover = product.images.filter(is_cover=True).first()
    if cover is None:
        cover = product.images.order_by("order").first()

    images = list(
        product.images.order_by("order").values_list("image", flat=True)
    )

    ctx = {
        "product.name": product.name,
        "product.slug": product.slug,
        "product.description": product.description,
        "product.price": str(product.price),
        "product.stock": str(product.stock),
        "product.active": str(product.active).lower(),
        "product.cover_image": cover.image.url if cover and cover.image else "",
        "product.images": images,
    }

    if product.category:
        ctx["product.category.name"] = product.category.name
        ctx["product.category.slug"] = product.category.slug
    else:
        ctx["product.category.name"] = ""
        ctx["product.category.slug"] = ""

    return ctx


def _get_category_context(category: Category) -> dict:
    """Builds the variable context for a category."""
    products = list(
        category.products.filter(active=True)
        .order_by("name")
        .values("id", "name", "slug", "price")
    )
    # Convert Decimal to str for JSON safety
    for p in products:
        if isinstance(p.get("price"), Decimal):
            p["price"] = str(p["price"])

    return {
        "category.name": category.name,
        "category.slug": category.slug,
        "category.products": products,
    }


_VAR_RE = re.compile(r"\{\{(\w+(?:\.\w+)*)\}\}")


def _resolve_value(value, context: dict):
    """Recursively resolve {{variables}} in a value."""
    if isinstance(value, str):
        # Check if the entire string is a single variable (return the raw value, not stringified)
        match = _VAR_RE.fullmatch(value.strip())
        if match:
            key = match.group(1)
            return context.get(key, value)
        # Otherwise do string interpolation for embedded variables
        def replacer(m):
            key = m.group(1)
            resolved = context.get(key, m.group(0))
            if isinstance(resolved, (list, dict)):
                return str(resolved)
            return str(resolved)
        return _VAR_RE.sub(replacer, value)
    if isinstance(value, dict):
        return {k: _resolve_value(v, context) for k, v in value.items()}
    if isinstance(value, list):
        return [_resolve_value(item, context) for item in value]
    return value


def resolve_template(template, entity) -> list[dict]:
    """
    Takes a PageTemplate and a Product or Category instance.
    Returns a list of block dicts with all {{variables}} resolved.
    """
    if template.entity_type == "product" and isinstance(entity, Product):
        context = _get_product_context(entity)
    elif template.entity_type == "category" and isinstance(entity, Category):
        context = _get_category_context(entity)
    else:
        raise ValueError(
            f"Entity type mismatch: template expects '{template.entity_type}' "
            f"but got {type(entity).__name__}"
        )

    resolved_blocks = []
    for block in template.blocks.order_by("order"):
        resolved_blocks.append({
            "id": block.id,
            "block_type": block.block_type,
            "content": _resolve_value(block.content, context),
            "image": block.image.url if block.image else "",
            "order": block.order,
        })

    return resolved_blocks
