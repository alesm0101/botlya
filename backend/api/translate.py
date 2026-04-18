from django.db import IntegrityError, transaction
from django.utils.text import slugify
from rest_framework import status
from rest_framework.response import Response

from core.translator import (
    TranslationError,
    apply_translated_block_strings,
    collect_translatable_block_strings,
    translate_batch,
)

MAX_SLUG_RETRIES = 10


def perform_entity_translate(
    *,
    request,
    source,
    entity_text_fields,
    entity_cloned_fields,
    block_model,
    block_parent_field,
    block_key_map,
    serializer_class,
    slug_source_field,
):
    """Clone `source` + its blocks into a new locale, optionally translating text fields.

    Returns a DRF Response. All DB writes happen inside transaction.atomic; any
    translation failure aborts before any write.
    """
    locale = request.data.get("locale")
    skip_translation = bool(request.data.get("skip_translation", False))

    workspace = source.workspace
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

    existing = type(source).objects.filter(
        workspace=workspace,
        translation_group=source.translation_group,
        locale=locale,
    ).first()
    if existing is not None:
        return Response(
            {"error": "translation_exists", "id": existing.id},
            status=status.HTTP_409_CONFLICT,
        )

    source_blocks = list(source.blocks.all().order_by("order"))

    entity_strings = [getattr(source, field) or "" for field in entity_text_fields]

    block_strings_per_block = [
        collect_translatable_block_strings(block.block_type, block.content or {}, block_key_map)
        for block in source_blocks
    ]

    if skip_translation:
        translated_entity = entity_strings
        translated_blocks = block_strings_per_block
    else:
        flat = list(entity_strings)
        for chunk in block_strings_per_block:
            flat.extend(chunk)
        try:
            translated_flat = translate_batch(flat, source.locale, locale)
        except TranslationError as e:
            return Response(
                {"error": "translation_failed", "message": str(e)},
                status=status.HTTP_502_BAD_GATEWAY,
            )
        translated_entity = translated_flat[:len(entity_strings)]
        translated_blocks = []
        cursor = len(entity_strings)
        for chunk in block_strings_per_block:
            translated_blocks.append(translated_flat[cursor:cursor + len(chunk)])
            cursor += len(chunk)

    new_entity_values = {field: value for field, value in zip(entity_text_fields, translated_entity)}
    for field in entity_cloned_fields:
        new_entity_values[field] = getattr(source, field)
    new_entity_values["workspace"] = workspace
    new_entity_values["locale"] = locale
    new_entity_values["translation_group"] = source.translation_group
    new_entity_values["status"] = "draft"

    with transaction.atomic():
        new_entity = _save_with_slug_retry(
            type(source), new_entity_values, slug_source_field, workspace, locale,
        )
        for block, translated_chunk in zip(source_blocks, translated_blocks):
            new_content, _ = apply_translated_block_strings(
                block.block_type, block.content or {}, block_key_map, translated_chunk,
            )
            block_model.objects.create(
                **{block_parent_field: new_entity},
                block_type=block.block_type,
                content=new_content,
                image=block.image,
                order=block.order,
            )

    serializer = serializer_class(new_entity, context={"request": request})
    return Response(serializer.data, status=status.HTTP_201_CREATED)


def _save_with_slug_retry(model_cls, values, slug_source_field, workspace, locale):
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
    raise IntegrityError(
        f"Could not generate a unique slug for {model_cls.__name__} in locale '{locale}'."
    )
