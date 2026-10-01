from functools import wraps

from django.db import IntegrityError, transaction
from django.utils.text import slugify
from rest_framework import status
from rest_framework.response import Response

from blog.models import Post, PostTranslation
from core.request_data import request_body
from core.translation_signals import disable_stale_signal
from core.translator import (
    PAGE_BLOCK_TRANSLATABLE,
    TranslationError,
    apply_translated_block_strings,
    collect_translatable_block_strings,
    translate_batch,
)
from pages.models import Page, PageBlock, PageBlockTranslation, PageTranslation
from products.models import Product, ProductTranslation
from services.models import Service, ServiceTranslation

MAX_SLUG_RETRIES = 10


def _with_stale_disabled(fn):
    """Suppress stale-signal propagation for the wrapped translate flow."""
    @wraps(fn)
    def wrapped(*args, **kwargs):
        with disable_stale_signal():
            return fn(*args, **kwargs)
    return wrapped


class _TranslationFailed(Exception):
    pass


def _failed_response(message):
    return Response(
        {"error": "translation_failed", "message": message},
        status=status.HTTP_502_BAD_GATEWAY,
    )


def _translate_strings(strings, source_locale, target_locale, skip):
    if skip or not strings:
        return list(strings)
    try:
        return translate_batch(strings, source_locale, target_locale)
    except TranslationError as e:
        raise _TranslationFailed(str(e)) from e


def _validate_target_locale(workspace, source_locale, target_locale):
    if not target_locale:
        return Response({"locale": "This field is required."}, status=status.HTTP_400_BAD_REQUEST)
    if target_locale == source_locale:
        return Response(
            {"locale": "Target locale must differ from source locale."},
            status=status.HTTP_400_BAD_REQUEST,
        )
    supported = workspace.supported_locales or []
    if target_locale not in supported:
        return Response(
            {"locale": f"Locale '{target_locale}' is not in workspace supported_locales."},
            status=status.HTTP_400_BAD_REQUEST,
        )
    return None


def _resolve_source_translation(canonical, workspace, default_locale):
    """Pick the source translation to base the new one on.

    Prefer workspace.default_locale; fall back to the first translation.
    Returns (translation, locale) or (None, None) if no translations exist.
    """
    translations = canonical.translations.all()
    if default_locale:
        src = next((t for t in translations if t.locale == default_locale), None)
        if src is not None:
            return src, src.locale
    src = next(iter(translations), None)
    return (src, src.locale) if src else (None, None)


def _save_translation_with_slug_retry(model_cls, values):
    base_slug = values.get("slug") or slugify(values.get("name", "") or values.get("title", "")) or "item"
    values = dict(values)
    for attempt in range(MAX_SLUG_RETRIES):
        values["slug"] = base_slug if attempt == 0 else f"{base_slug}-{attempt + 1}"
        try:
            with transaction.atomic():
                return model_cls.objects.create(**values)
        except IntegrityError:
            continue
    raise IntegrityError(f"Could not generate a unique slug for {model_cls.__name__}.")


# -------------------- Pages --------------------

PAGE_TEXT_FIELDS = [
    "title", "subtitle", "description", "short_description",
    "meta_title", "meta_description",
]


@_with_stale_disabled
def perform_page_translate(*, request, page):
    """Create a PageTranslation (and PageBlockTranslations) for a target locale.

    Returns 409 translation_exists if a translation for (page, locale) exists.
    Cascades to each PageBlock: creates a PageBlockTranslation for enabled
    locales that don't yet have one.
    """
    workspace = page.workspace
    locale = request_body(request).get("locale")
    skip = bool(request_body(request).get("skip_translation", False))

    source, source_locale = _resolve_source_translation(page, workspace, workspace.default_locale)
    if source is None:
        return Response(
            {"error": "no_source_translation",
             "message": "The page has no translations to use as source."},
            status=status.HTTP_409_CONFLICT,
        )

    error = _validate_target_locale(workspace, source_locale, locale)
    if error:
        return error

    existing = PageTranslation.objects.filter(page=page, locale=locale).first()
    if existing is not None:
        return Response(
            {"error": "translation_exists", "id": str(existing.id)},
            status=status.HTTP_409_CONFLICT,
        )

    entity_strings = [getattr(source, f) or "" for f in PAGE_TEXT_FIELDS]

    blocks_to_translate = [
        b for b in page.blocks.prefetch_related("translations").all()
        if b.is_enabled_for_locale(locale)
        and not any(t.locale == locale for t in b.translations.all())
    ]
    block_source_contents = []
    block_strings_per_block = []
    for block in blocks_to_translate:
        source_block_tr = next(
            (t for t in block.translations.all() if t.locale == source_locale),
            None,
        )
        source_content = (source_block_tr.content if source_block_tr else {}) or {}
        block_source_contents.append(source_content)
        block_strings_per_block.append(
            collect_translatable_block_strings(block.block_type, source_content, PAGE_BLOCK_TRANSLATABLE)
        )

    flat = list(entity_strings)
    for chunk in block_strings_per_block:
        flat.extend(chunk)

    try:
        translated_flat = _translate_strings(flat, source_locale, locale, skip)
    except _TranslationFailed as e:
        return _failed_response(str(e))

    translated_entity = translated_flat[:len(entity_strings)]
    cursor = len(entity_strings)
    translated_per_block = []
    for chunk in block_strings_per_block:
        translated_per_block.append(translated_flat[cursor:cursor + len(chunk)])
        cursor += len(chunk)

    entity_values = {f: v for f, v in zip(PAGE_TEXT_FIELDS, translated_entity)}
    entity_values["page"] = page
    entity_values["workspace"] = workspace
    entity_values["locale"] = locale
    entity_values["translation_status"] = "draft"
    entity_values["slug"] = slugify(entity_values.get("title", "")) or slugify(source.slug)

    with transaction.atomic():
        new_tr = _save_translation_with_slug_retry(PageTranslation, entity_values)
        for block, source_content, chunk in zip(
            blocks_to_translate, block_source_contents, translated_per_block,
        ):
            new_content, _ = apply_translated_block_strings(
                block.block_type, source_content, PAGE_BLOCK_TRANSLATABLE, chunk,
            )
            PageBlockTranslation.objects.create(
                block=block, locale=locale, content=new_content,
            )

    from .serializers import PageTranslationSerializer
    return Response(
        PageTranslationSerializer(new_tr, context={"request": request}).data,
        status=status.HTTP_201_CREATED,
    )


@_with_stale_disabled
def perform_page_block_translate(*, request, block):
    """Create a PageBlockTranslation for a single block in a target locale."""
    workspace = block.page.workspace
    locale = request_body(request).get("locale")
    skip = bool(request_body(request).get("skip_translation", False))

    source_tr, source_locale = _resolve_source_translation(
        block, workspace, workspace.default_locale,
    )
    if source_tr is None:
        return Response(
            {"error": "no_source_translation",
             "message": "The block has no source translation."},
            status=status.HTTP_409_CONFLICT,
        )

    error = _validate_target_locale(workspace, source_locale, locale)
    if error:
        return error

    existing = PageBlockTranslation.objects.filter(block=block, locale=locale).first()
    if existing is not None:
        return Response(
            {"error": "translation_exists", "id": str(existing.id)},
            status=status.HTTP_409_CONFLICT,
        )

    source_content = source_tr.content or {}
    strings = collect_translatable_block_strings(
        block.block_type, source_content, PAGE_BLOCK_TRANSLATABLE,
    )
    try:
        translated = _translate_strings(strings, source_locale, locale, skip)
    except _TranslationFailed as e:
        return _failed_response(str(e))
    new_content, _ = apply_translated_block_strings(
        block.block_type, source_content, PAGE_BLOCK_TRANSLATABLE, translated,
    )
    tr = PageBlockTranslation.objects.create(block=block, locale=locale, content=new_content)

    from .serializers import PageBlockTranslationSerializer
    return Response(
        PageBlockTranslationSerializer(tr, context={"request": request}).data,
        status=status.HTTP_201_CREATED,
    )


# -------------------- Services --------------------

SERVICE_TEXT_FIELDS = ["name", "subtitle", "description", "short_description"]


@_with_stale_disabled
def perform_service_translate(*, request, service):
    workspace = service.workspace
    locale = request_body(request).get("locale")
    skip = bool(request_body(request).get("skip_translation", False))

    source, source_locale = _resolve_source_translation(service, workspace, workspace.default_locale)
    if source is None:
        return Response(
            {"error": "no_source_translation"},
            status=status.HTTP_409_CONFLICT,
        )

    error = _validate_target_locale(workspace, source_locale, locale)
    if error:
        return error

    existing = ServiceTranslation.objects.filter(service=service, locale=locale).first()
    if existing is not None:
        return Response(
            {"error": "translation_exists", "id": str(existing.id)},
            status=status.HTTP_409_CONFLICT,
        )

    strings = [getattr(source, f) or "" for f in SERVICE_TEXT_FIELDS]
    try:
        translated = _translate_strings(strings, source_locale, locale, skip)
    except _TranslationFailed as e:
        return _failed_response(str(e))

    values = {f: v for f, v in zip(SERVICE_TEXT_FIELDS, translated)}
    values["service"] = service
    values["workspace"] = workspace
    values["locale"] = locale
    values["translation_status"] = "draft"
    values["slug"] = slugify(values.get("name", "")) or slugify(source.slug)
    tr = _save_translation_with_slug_retry(ServiceTranslation, values)

    from .serializers import ServiceTranslationSerializer
    return Response(
        ServiceTranslationSerializer(tr, context={"request": request}).data,
        status=status.HTTP_201_CREATED,
    )


# -------------------- Products --------------------

PRODUCT_TEXT_FIELDS = ["name", "description"]


@_with_stale_disabled
def perform_product_translate(*, request, product):
    workspace = product.workspace
    locale = request_body(request).get("locale")
    skip = bool(request_body(request).get("skip_translation", False))

    source, source_locale = _resolve_source_translation(product, workspace, workspace.default_locale)
    if source is None:
        return Response({"error": "no_source_translation"}, status=status.HTTP_409_CONFLICT)

    error = _validate_target_locale(workspace, source_locale, locale)
    if error:
        return error

    existing = ProductTranslation.objects.filter(product=product, locale=locale).first()
    if existing is not None:
        return Response(
            {"error": "translation_exists", "id": str(existing.id)},
            status=status.HTTP_409_CONFLICT,
        )

    strings = [getattr(source, f) or "" for f in PRODUCT_TEXT_FIELDS]
    try:
        translated = _translate_strings(strings, source_locale, locale, skip)
    except _TranslationFailed as e:
        return _failed_response(str(e))
    values = {f: v for f, v in zip(PRODUCT_TEXT_FIELDS, translated)}
    values["product"] = product
    values["workspace"] = workspace
    values["locale"] = locale
    values["slug"] = slugify(values.get("name", "")) or slugify(source.slug)
    tr = _save_translation_with_slug_retry(ProductTranslation, values)

    from .serializers import ProductTranslationSerializer
    return Response(
        ProductTranslationSerializer(tr, context={"request": request}).data,
        status=status.HTTP_201_CREATED,
    )


# -------------------- Posts --------------------

POST_TEXT_FIELDS = ["title", "content", "excerpt"]


@_with_stale_disabled
def perform_post_translate(*, request, post):
    workspace = post.workspace
    locale = request_body(request).get("locale")
    skip = bool(request_body(request).get("skip_translation", False))

    source, source_locale = _resolve_source_translation(post, workspace, workspace.default_locale)
    if source is None:
        return Response({"error": "no_source_translation"}, status=status.HTTP_409_CONFLICT)

    error = _validate_target_locale(workspace, source_locale, locale)
    if error:
        return error

    existing = PostTranslation.objects.filter(post=post, locale=locale).first()
    if existing is not None:
        return Response(
            {"error": "translation_exists", "id": str(existing.id)},
            status=status.HTTP_409_CONFLICT,
        )

    strings = [getattr(source, f) or "" for f in POST_TEXT_FIELDS]
    try:
        translated = _translate_strings(strings, source_locale, locale, skip)
    except _TranslationFailed as e:
        return _failed_response(str(e))
    values = {f: v for f, v in zip(POST_TEXT_FIELDS, translated)}
    values["post"] = post
    values["workspace"] = workspace
    values["locale"] = locale
    values["slug"] = slugify(values.get("title", "")) or slugify(source.slug)
    tr = _save_translation_with_slug_retry(PostTranslation, values)

    from .serializers import PostTranslationSerializer
    return Response(
        PostTranslationSerializer(tr, context={"request": request}).data,
        status=status.HTTP_201_CREATED,
    )


# -------------------- Categories (generic) --------------------

@_with_stale_disabled
def perform_category_translate(*, request, category, translation_model, parent_fk):
    """Generic translator for Category/ServiceCategory/PostCategory. Text: name only."""
    workspace = category.workspace
    locale = request_body(request).get("locale")
    skip = bool(request_body(request).get("skip_translation", False))

    source, source_locale = _resolve_source_translation(category, workspace, workspace.default_locale)
    if source is None:
        return Response({"error": "no_source_translation"}, status=status.HTTP_409_CONFLICT)

    error = _validate_target_locale(workspace, source_locale, locale)
    if error:
        return error

    existing = translation_model.objects.filter(**{parent_fk: category, "locale": locale}).first()
    if existing is not None:
        return Response(
            {"error": "translation_exists", "id": str(existing.id)},
            status=status.HTTP_409_CONFLICT,
        )

    try:
        translated = _translate_strings([source.name or ""], source_locale, locale, skip)
    except _TranslationFailed as e:
        return _failed_response(str(e))

    values = {
        "name": translated[0],
        parent_fk: category,
        "workspace": workspace,
        "locale": locale,
        "slug": slugify(translated[0]) or slugify(source.slug),
    }
    return _save_translation_with_slug_retry(translation_model, values)
