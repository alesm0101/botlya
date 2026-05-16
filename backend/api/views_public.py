from django.db.models import Prefetch
from django.shortcuts import get_object_or_404
from drf_spectacular.utils import OpenApiParameter, OpenApiResponse, extend_schema
from rest_framework.decorators import api_view, permission_classes
from rest_framework.permissions import AllowAny
from rest_framework.response import Response

from pages.models import Page, PageBlock, PageBlockTranslation, PageTranslation
from services.models import (
    Service, ServiceCategory, ServiceCategoryTranslation, ServiceTranslation,
)
from tenants.models import Tenant, Workspace

from .serializers import (
    PublicPageListSerializer,
    PublicPageSerializer,
    PublicServiceDetailSerializer,
    PublicServiceListSerializer,
)


def _get_workspace(tenant_slug, workspace_slug):
    tenant = get_object_or_404(Tenant, slug=tenant_slug, active=True)
    return get_object_or_404(Workspace, tenant=tenant, slug=workspace_slug, active=True)


def _category_name_slug(service, locale):
    if service.category_id is None:
        return None, None
    tr = (
        ServiceCategoryTranslation.objects
        .filter(category_id=service.category_id, locale=locale)
        .first()
    )
    if tr is None:
        tr = (
            ServiceCategoryTranslation.objects
            .filter(category_id=service.category_id)
            .first()
        )
    if tr is None:
        return None, None
    return tr.slug, tr.name


def _flatten_service(service, service_tr, locale, default_locale, *, include_detail=False):
    category_slug, category_name = _category_name_slug(service, locale)
    payload = {
        "name": service_tr.name,
        "slug": service_tr.slug,
        "subtitle": service_tr.subtitle,
        "short_description": service_tr.short_description,
        "price": str(service.price) if service.price is not None else None,
        "price_max": str(service.price_max) if service.price_max is not None else None,
        "price_type": service.price_type,
        "duration_minutes": service.duration_minutes,
        "hero_image": service.hero_image.url if service.hero_image else "",
        "category_slug": category_slug,
        "category_name": category_name,
    }
    if include_detail:
        landing_slug = None
        landing = service.linked_pages.first()
        if landing is not None:
            landing_tr = (
                PageTranslation.objects.filter(
                    page=landing, locale=locale, translation_status="published",
                ).first()
                or PageTranslation.objects.filter(
                    page=landing, locale=default_locale, translation_status="published",
                ).first()
            )
            if landing_tr is not None:
                landing_slug = landing_tr.slug
        translations = [
            {"locale": t.locale, "slug": t.slug}
            for t in service.translations.filter(translation_status="published").exclude(locale=locale)
        ]
        payload.update({
            "description": service_tr.description,
            "buffer_minutes": service.buffer_minutes,
            "capacity": service.capacity,
            "locale": service_tr.locale,
            "landing_page_slug": landing_slug,
            "translations": translations,
        })
    return payload


@extend_schema(
    tags=["Public"],
    parameters=[
        OpenApiParameter(name="tenant_slug", location="path", type=str),
        OpenApiParameter(name="workspace_slug", location="path", type=str),
        OpenApiParameter(name="locale", location="path", type=str),
    ],
    responses={
        200: PublicServiceListSerializer(many=True),
        404: OpenApiResponse(description="Tenant or workspace not found"),
    },
)
@api_view(["GET"])
@permission_classes([AllowAny])
def public_services_list(request, tenant_slug, workspace_slug, locale=None):
    """List active services for a workspace in a given locale."""
    workspace = _get_workspace(tenant_slug, workspace_slug)
    effective_locale = locale or workspace.default_locale
    service_trs = (
        ServiceTranslation.objects
        .filter(
            workspace=workspace, locale=effective_locale,
            service__status="active", translation_status="published",
        )
        .select_related("service", "service__category")
        .order_by("name")
    )
    payload = [
        _flatten_service(tr.service, tr, effective_locale, workspace.default_locale)
        for tr in service_trs
    ]
    return Response(payload)


@extend_schema(
    tags=["Public"],
    parameters=[
        OpenApiParameter(name="tenant_slug", location="path", type=str),
        OpenApiParameter(name="workspace_slug", location="path", type=str),
        OpenApiParameter(name="locale", location="path", type=str),
        OpenApiParameter(name="slug", location="path", type=str),
    ],
    responses={
        200: PublicServiceDetailSerializer,
        404: OpenApiResponse(description="Service, tenant, or workspace not found"),
    },
)
@api_view(["GET"])
@permission_classes([AllowAny])
def public_service_detail(request, tenant_slug, workspace_slug, slug, locale=None):
    workspace = _get_workspace(tenant_slug, workspace_slug)
    effective_locale = locale or workspace.default_locale
    service_tr = get_object_or_404(
        ServiceTranslation.objects.select_related("service", "service__category"),
        workspace=workspace,
        locale=effective_locale,
        slug=slug,
        service__status="active",
        translation_status="published",
    )
    payload = _flatten_service(
        service_tr.service, service_tr, effective_locale, workspace.default_locale,
        include_detail=True,
    )
    return Response(payload)


@extend_schema(
    tags=["Public"],
    parameters=[
        OpenApiParameter(name="tenant_slug", location="path", type=str),
        OpenApiParameter(name="workspace_slug", location="path", type=str),
        OpenApiParameter(name="slug", location="path", type=str),
    ],
    responses={200: OpenApiResponse(description="List of available translations")},
)
@api_view(["GET"])
@permission_classes([AllowAny])
def public_service_translations(request, tenant_slug, workspace_slug, slug):
    workspace = _get_workspace(tenant_slug, workspace_slug)
    service_tr = get_object_or_404(
        ServiceTranslation.objects.select_related("service"),
        workspace=workspace, slug=slug,
        service__status="active", translation_status="published",
    )
    siblings = (
        ServiceTranslation.objects.filter(
            service=service_tr.service, translation_status="published",
        )
        .values("locale", "slug")
    )
    return Response(list(siblings))


# -------------------- Public Pages --------------------

def _page_parent_slug(page, locale, default_locale):
    if page.parent_id is None:
        return None
    tr = (
        PageTranslation.objects.filter(
            page_id=page.parent_id, locale=locale, translation_status="published",
        ).first()
        or PageTranslation.objects.filter(
            page_id=page.parent_id, locale=default_locale, translation_status="published",
        ).first()
    )
    return tr.slug if tr else None


def _rewrite_dynamic_block_content(block_type, content, page):
    """Translate internal ids embedded in dynamic block content to slugs."""
    raw = dict(content or {})
    if block_type == "service_list":
        category_id = raw.pop("category_id", None)
        if category_id is not None:
            cat = ServiceCategory.objects.filter(pk=category_id).first()
            raw["category_slug"] = (
                cat.translations.first().slug if cat and cat.translations.exists() else None
            )
    elif block_type == "booking":
        service_id = raw.pop("service_id", None)
        if service_id is not None:
            svc = Service.objects.filter(pk=service_id).first()
            raw["service_slug"] = (
                svc.translations.first().slug if svc and svc.translations.exists() else None
            )
    elif block_type == "service_detail":
        svc = page.linked_service
        if svc is not None:
            tr = svc.translations.first()
            raw["service"] = {
                "slug": tr.slug if tr else None,
                "name": tr.name if tr else None,
                "subtitle": tr.subtitle if tr else "",
                "short_description": tr.short_description if tr else "",
                "price": str(svc.price) if svc.price is not None else None,
                "price_max": str(svc.price_max) if svc.price_max is not None else None,
                "price_type": svc.price_type,
                "duration_minutes": svc.duration_minutes,
                "hero_image": svc.hero_image.url if svc.hero_image else "",
            }
        else:
            raw["service"] = None
    return raw


def _materialize_gallery_images(block, locale, default_locale):
    """Build the public `content.images` list from PageBlockGalleryImage rows.

    Each entry: {url, external_url, alt, caption, is_cover, order}. alt/caption
    fall back to default_locale, then to empty.
    """
    images = []
    # Don't re-apply prefetch_related here — the caller already prefetched
    # gallery_images__translations on the blocks queryset, and reapplying
    # invalidates that cache and runs an extra query per block.
    for gi in block.gallery_images.all():
        translations = {t.locale: t for t in gi.translations.all()}
        tr = translations.get(locale) or translations.get(default_locale)
        images.append({
            "url": gi.image.url if gi.image else "",
            "external_url": gi.external_url or "",
            "alt": tr.alt if tr else "",
            "caption": tr.caption if tr else "",
            "link_url": tr.link_url if tr else "",
            "link_label": tr.link_label if tr else "",
            "is_cover": gi.is_cover,
            "order": gi.order,
        })
    return images


def _build_blocks_payload(page, locale, default_locale):
    blocks = page.blocks.prefetch_related(
        "translations", "gallery_images__translations",
    ).order_by("order")
    payload = []
    fallback_markers = {}
    for block in blocks:
        if not block.is_enabled_for_locale(locale):
            continue
        translations = {t.locale: t for t in block.translations.all()}
        tr = translations.get(locale) or translations.get(default_locale)
        content = tr.content if tr else {}
        if tr is not None and tr.locale != locale:
            fallback_markers[str(block.id)] = tr.locale
        content = _rewrite_dynamic_block_content(block.block_type, content, page)
        if block.block_type == "gallery":
            content = {
                **content,
                "images": _materialize_gallery_images(block, locale, default_locale),
            }
        payload.append({
            "block_type": block.block_type,
            "content": content,
            "image": block.image.url if block.image else "",
            "order": block.order,
        })
    return payload, fallback_markers


@extend_schema(
    tags=["Public"],
    parameters=[
        OpenApiParameter(name="tenant_slug", location="path", type=str),
        OpenApiParameter(name="workspace_slug", location="path", type=str),
        OpenApiParameter(name="locale", location="path", type=str),
    ],
    responses={
        200: PublicPageListSerializer(many=True),
        404: OpenApiResponse(description="Tenant or workspace not found"),
    },
)
@api_view(["GET"])
@permission_classes([AllowAny])
def public_pages_list(request, tenant_slug, workspace_slug, locale=None):
    workspace = _get_workspace(tenant_slug, workspace_slug)
    effective_locale = locale or workspace.default_locale
    trs = (
        PageTranslation.objects
        .filter(
            workspace=workspace, locale=effective_locale,
            page__status="active", page__type="page",
            translation_status="published",
        )
        .select_related("page", "page__parent")
        .order_by("page__order", "title")
    )
    payload = []
    for tr in trs:
        payload.append({
            "type": tr.page.type,
            "title": tr.title,
            "slug": tr.slug,
            "subtitle": tr.subtitle,
            "short_description": tr.short_description,
            "locale": tr.locale,
            "parent_slug": _page_parent_slug(tr.page, effective_locale, workspace.default_locale),
        })
    return Response(payload)


@extend_schema(
    tags=["Public"],
    parameters=[
        OpenApiParameter(name="tenant_slug", location="path", type=str),
        OpenApiParameter(name="workspace_slug", location="path", type=str),
        OpenApiParameter(name="locale", location="path", type=str),
        OpenApiParameter(name="slug", location="path", type=str),
    ],
    responses={
        200: PublicPageSerializer,
        404: OpenApiResponse(description="Page, tenant, or workspace not found"),
    },
)
@api_view(["GET"])
@permission_classes([AllowAny])
def public_page_detail(request, tenant_slug, workspace_slug, slug, locale=None):
    workspace = _get_workspace(tenant_slug, workspace_slug)
    effective_locale = locale or workspace.default_locale
    page_tr = get_object_or_404(
        PageTranslation.objects.select_related("page", "page__parent", "page__linked_service"),
        workspace=workspace, locale=effective_locale, slug=slug,
        page__status="active", page__type="page",
        translation_status="published",
    )
    page = page_tr.page
    blocks, fallback_markers = _build_blocks_payload(page, effective_locale, workspace.default_locale)
    linked_service_slug = None
    if page.linked_service_id is not None:
        svc_tr = (
            ServiceTranslation.objects.filter(
                service_id=page.linked_service_id, locale=effective_locale,
                translation_status="published",
            ).first()
            or ServiceTranslation.objects.filter(
                service_id=page.linked_service_id, translation_status="published",
            ).first()
        )
        linked_service_slug = svc_tr.slug if svc_tr else None

    translations = [
        {"locale": t.locale, "slug": t.slug}
        for t in page.translations.filter(translation_status="published").exclude(locale=effective_locale)
    ]
    return Response({
        "type": page.type,
        "title": page_tr.title,
        "slug": page_tr.slug,
        "subtitle": page_tr.subtitle,
        "description": page_tr.description,
        "short_description": page_tr.short_description,
        "locale": page_tr.locale,
        "meta_title": page_tr.meta_title,
        "meta_description": page_tr.meta_description,
        "parent_slug": _page_parent_slug(page, effective_locale, workspace.default_locale),
        "linked_service_slug": linked_service_slug,
        "blocks": blocks,
        "translations": translations,
        "fallback_locales": fallback_markers,
    })


@extend_schema(
    tags=["Public"],
    parameters=[
        OpenApiParameter(name="tenant_slug", location="path", type=str),
        OpenApiParameter(name="workspace_slug", location="path", type=str),
        OpenApiParameter(name="slug", location="path", type=str),
    ],
    responses={200: OpenApiResponse(description="List of available translations")},
)
@api_view(["GET"])
@permission_classes([AllowAny])
def public_page_translations(request, tenant_slug, workspace_slug, slug):
    workspace = _get_workspace(tenant_slug, workspace_slug)
    page_tr = get_object_or_404(
        PageTranslation.objects.select_related("page"),
        workspace=workspace, slug=slug,
        page__status="active", translation_status="published",
    )
    siblings = (
        PageTranslation.objects.filter(
            page=page_tr.page, translation_status="published",
        ).values("locale", "slug")
    )
    return Response(list(siblings))
