from django.db import IntegrityError, transaction
from django.utils.text import slugify
from rest_framework import status
from rest_framework.response import Response

from core.translator import (
    PAGE_BLOCK_TRANSLATABLE,
    TranslationError,
    apply_translated_block_strings,
    collect_translatable_block_strings,
    translate_batch,
)
from pages.models import Page, PageBlock
from services.models import Service

MAX_SLUG_RETRIES = 10

SERVICE_TEXT_FIELDS = [
    "name", "subtitle", "description", "short_description",
]
SERVICE_CLONED_FIELDS = [
    "category", "price", "price_max", "price_type",
    "duration_minutes", "buffer_minutes", "capacity",
    "auto_confirm", "hero_image",
]

PAGE_TEXT_FIELDS = [
    "title", "subtitle", "description", "short_description",
    "meta_title", "meta_description",
]
PAGE_CLONED_FIELDS = ["parent", "order", "type"]


def _validate_target_locale(workspace, source, locale):
    if not locale:
        return Response({"locale": "This field is required."}, status=status.HTTP_400_BAD_REQUEST)
    if locale == source.locale:
        return Response({"locale": "Target locale must differ from source locale."}, status=status.HTTP_400_BAD_REQUEST)
    supported = workspace.supported_locales or []
    if locale not in supported:
        return Response(
            {"locale": f"Locale '{locale}' is not in workspace supported_locales."},
            status=status.HTTP_400_BAD_REQUEST,
        )
    return None


def _check_duplicate(model_cls, workspace, source, locale):
    existing = model_cls.objects.filter(
        workspace=workspace,
        translation_group=source.translation_group,
        locale=locale,
    ).first()
    if existing is not None:
        return Response(
            {"error": "translation_exists", "id": existing.id},
            status=status.HTTP_409_CONFLICT,
        )
    return None


def _translate_strings(strings, source_locale, target_locale, skip):
    if skip:
        return list(strings)
    try:
        return translate_batch(strings, source_locale, target_locale)
    except TranslationError as e:
        raise _TranslationFailed(str(e)) from e


class _TranslationFailed(Exception):
    pass


def _failed_response(message):
    return Response(
        {"error": "translation_failed", "message": message},
        status=status.HTTP_502_BAD_GATEWAY,
    )


def _save_with_slug_retry(model_cls, values, slug_source_field):
    base_slug = slugify(values.get(slug_source_field, "")) or "item"
    values = dict(values)
    for attempt in range(MAX_SLUG_RETRIES):
        values["slug"] = base_slug if attempt == 0 else f"{base_slug}-{attempt + 1}"
        try:
            with transaction.atomic():
                instance = model_cls(**values)
                instance.save()
                return instance
        except IntegrityError:
            continue
    raise IntegrityError(f"Could not generate a unique slug for {model_cls.__name__}.")


def perform_service_translate(*, request, source):
    """Translate a Service into a new locale.

    Clones the Service (entity fields only — Services no longer have blocks).
    If the source has a linked Page for the source locale, cascades: clones
    and translates the Page too, linking it to the new Service.
    """
    workspace = source.workspace
    locale = request.data.get("locale")
    skip = bool(request.data.get("skip_translation", False))

    error = _validate_target_locale(workspace, source, locale)
    if error:
        return error
    error = _check_duplicate(Service, workspace, source, locale)
    if error:
        return error

    linked_page = source.linked_pages.filter(locale=source.locale).first()

    entity_strings = [getattr(source, f) or "" for f in SERVICE_TEXT_FIELDS]

    page_block_strings_per_block = []
    page_entity_strings = []
    if linked_page is not None:
        page_entity_strings = [getattr(linked_page, f) or "" for f in PAGE_TEXT_FIELDS]
        page_blocks = list(linked_page.blocks.all().order_by("order"))
        page_block_strings_per_block = [
            collect_translatable_block_strings(b.block_type, b.content or {}, PAGE_BLOCK_TRANSLATABLE)
            for b in page_blocks
        ]

    flat = list(entity_strings) + list(page_entity_strings)
    for chunk in page_block_strings_per_block:
        flat.extend(chunk)

    try:
        translated_flat = _translate_strings(flat, source.locale, locale, skip)
    except _TranslationFailed as e:
        return _failed_response(str(e))

    translated_entity = translated_flat[:len(entity_strings)]
    cursor = len(entity_strings)
    translated_page_entity = translated_flat[cursor:cursor + len(page_entity_strings)]
    cursor += len(page_entity_strings)
    translated_page_blocks = []
    for chunk in page_block_strings_per_block:
        translated_page_blocks.append(translated_flat[cursor:cursor + len(chunk)])
        cursor += len(chunk)

    new_service_values = {f: v for f, v in zip(SERVICE_TEXT_FIELDS, translated_entity)}
    for f in SERVICE_CLONED_FIELDS:
        new_service_values[f] = getattr(source, f)
    new_service_values["workspace"] = workspace
    new_service_values["locale"] = locale
    new_service_values["translation_group"] = source.translation_group
    new_service_values["status"] = "draft"

    with transaction.atomic():
        new_service = _save_with_slug_retry(Service, new_service_values, "name")
        if linked_page is not None:
            _clone_page_in_transaction(
                source_page=linked_page,
                workspace=workspace,
                locale=locale,
                linked_service=new_service,
                translated_entity=translated_page_entity,
                translated_blocks=translated_page_blocks,
            )

    from .serializers import ServiceSerializer
    return Response(
        ServiceSerializer(new_service, context={"request": request}).data,
        status=status.HTTP_201_CREATED,
    )


def _clone_page_in_transaction(*, source_page, workspace, locale, linked_service, translated_entity, translated_blocks):
    """Create a cloned Page + its blocks. Assumes we're already inside transaction.atomic."""
    source_blocks = list(source_page.blocks.all().order_by("order"))
    new_values = {f: v for f, v in zip(PAGE_TEXT_FIELDS, translated_entity)}
    for f in PAGE_CLONED_FIELDS:
        new_values[f] = getattr(source_page, f)
    new_values["workspace"] = workspace
    new_values["locale"] = locale
    new_values["translation_group"] = source_page.translation_group
    new_values["status"] = "draft"
    new_values["linked_service"] = linked_service
    new_page = _save_with_slug_retry(Page, new_values, "title")

    for src_block, translated_chunk in zip(source_blocks, translated_blocks):
        new_content, _ = apply_translated_block_strings(
            src_block.block_type, src_block.content or {}, PAGE_BLOCK_TRANSLATABLE, translated_chunk,
        )
        PageBlock.objects.create(
            page=new_page,
            block_type=src_block.block_type,
            content=new_content,
            image=src_block.image,
            order=src_block.order,
        )
    return new_page


def perform_page_translate(*, request, source):
    """Translate a Page into a new locale.

    If the Page has type='service' with linked_service, the target-locale
    service must already exist (lookup by translation_group + locale). If
    missing → 409 linked_service_not_translated.
    """
    workspace = source.workspace
    locale = request.data.get("locale")
    skip = bool(request.data.get("skip_translation", False))

    error = _validate_target_locale(workspace, source, locale)
    if error:
        return error
    error = _check_duplicate(Page, workspace, source, locale)
    if error:
        return error

    new_linked_service = None
    if source.type == "service" and source.linked_service_id is not None:
        new_linked_service = Service.objects.filter(
            workspace=workspace,
            translation_group=source.linked_service.translation_group,
            locale=locale,
        ).first()
        if new_linked_service is None:
            return Response(
                {"error": "linked_service_not_translated",
                 "message": f"Translate the linked service to locale '{locale}' first."},
                status=status.HTTP_409_CONFLICT,
            )

    source_blocks = list(source.blocks.all().order_by("order"))
    entity_strings = [getattr(source, f) or "" for f in PAGE_TEXT_FIELDS]
    block_strings_per_block = [
        collect_translatable_block_strings(b.block_type, b.content or {}, PAGE_BLOCK_TRANSLATABLE)
        for b in source_blocks
    ]

    flat = list(entity_strings)
    for chunk in block_strings_per_block:
        flat.extend(chunk)

    try:
        translated_flat = _translate_strings(flat, source.locale, locale, skip)
    except _TranslationFailed as e:
        return _failed_response(str(e))

    translated_entity = translated_flat[:len(entity_strings)]
    cursor = len(entity_strings)
    translated_blocks = []
    for chunk in block_strings_per_block:
        translated_blocks.append(translated_flat[cursor:cursor + len(chunk)])
        cursor += len(chunk)

    with transaction.atomic():
        new_page = _clone_page_in_transaction(
            source_page=source,
            workspace=workspace,
            locale=locale,
            linked_service=new_linked_service,
            translated_entity=translated_entity,
            translated_blocks=translated_blocks,
        )

    from .serializers import PageSerializer
    return Response(
        PageSerializer(new_page, context={"request": request}).data,
        status=status.HTTP_201_CREATED,
    )
