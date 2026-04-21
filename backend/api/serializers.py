from rest_framework import serializers

from billing.models import APIKey, Plan, Subscription
from blog.models import Post, PostCategory
from bookings.models import Appointment, Availability, AvailabilityOverride
from services.models import Service, ServiceCategory
from pages.models import Page, PageBlock
from products.models import Category, Product, ProductImage
from tenants.models import Workspace


# Workspaces

class WorkspaceSerializer(serializers.ModelSerializer):
    class Meta:
        model = Workspace
        fields = ["id", "tenant", "name", "slug", "active", "default_locale", "supported_locales", "created_at", "updated_at"]
        read_only_fields = ["tenant", "slug", "created_at", "updated_at"]


# Products

class CategorySerializer(serializers.ModelSerializer):
    class Meta:
        model = Category
        fields = ["id", "workspace", "name", "slug", "created_at", "updated_at"]
        read_only_fields = ["workspace", "slug", "created_at", "updated_at"]


class ProductImageSerializer(serializers.ModelSerializer):
    class Meta:
        model = ProductImage
        fields = ["id", "image", "alt_text", "order", "is_cover", "created_at", "updated_at"]
        read_only_fields = ["created_at", "updated_at"]


class ProductSerializer(serializers.ModelSerializer):
    images = ProductImageSerializer(many=True, read_only=True)

    class Meta:
        model = Product
        fields = [
            "id", "workspace", "category", "name", "slug", "price", "stock",
            "description", "status", "images", "created_at", "updated_at",
        ]
        read_only_fields = ["workspace", "slug", "created_at", "updated_at"]


# Pages

class PageBlockSerializer(serializers.ModelSerializer):
    class Meta:
        model = PageBlock
        fields = ["id", "block_type", "content", "image", "order", "created_at", "updated_at"]
        read_only_fields = ["created_at", "updated_at"]

    def validate_block_type(self, value):
        page = self.context.get("page_instance")
        if value == "service_detail":
            page_type = page.type if page is not None else self.initial_data.get("_page_type")
            if page_type != "service":
                raise serializers.ValidationError(
                    "service_detail blocks are only allowed on Pages with type='service'."
                )
        return value


class PageSerializer(serializers.ModelSerializer):
    blocks = PageBlockSerializer(many=True, read_only=True)

    class Meta:
        model = Page
        fields = [
            "id", "workspace", "type", "linked_service",
            "title", "slug", "subtitle", "description", "short_description",
            "parent", "order", "status", "locale", "translation_group",
            "meta_title", "meta_description", "blocks",
            "created_at", "updated_at", "deleted_at",
        ]
        read_only_fields = ["workspace", "slug", "created_at", "updated_at", "deleted_at"]

    def validate(self, attrs):
        page_type = attrs.get("type", getattr(self.instance, "type", "page"))
        linked_service = attrs.get("linked_service", getattr(self.instance, "linked_service", None))
        if page_type == "service" and linked_service is None:
            raise serializers.ValidationError(
                {"linked_service": "A Page with type='service' must have linked_service set."}
            )
        if linked_service is not None:
            locale = attrs.get("locale", getattr(self.instance, "locale", None))
            if locale and linked_service.locale != locale:
                raise serializers.ValidationError(
                    {"linked_service": "linked_service locale must match Page locale."}
                )
            expected_workspace = (
                attrs.get("workspace")
                or getattr(self.instance, "workspace", None)
                or getattr(self.context.get("request"), "workspace", None)
            )
            if expected_workspace and linked_service.workspace_id != expected_workspace.id:
                raise serializers.ValidationError(
                    {"linked_service": "linked_service must belong to the same workspace."}
                )
            qs = Page.objects.filter(linked_service=linked_service, locale=locale)
            if self.instance is not None:
                qs = qs.exclude(pk=self.instance.pk)
            if qs.exists():
                raise serializers.ValidationError(
                    {"linked_service": "This service already has a landing page in this locale."}
                )
        return attrs


# Blog

class PostCategorySerializer(serializers.ModelSerializer):
    class Meta:
        model = PostCategory
        fields = ["id", "workspace", "name", "slug", "created_at", "updated_at"]
        read_only_fields = ["workspace", "slug", "created_at", "updated_at"]


class PostSerializer(serializers.ModelSerializer):
    author_username = serializers.CharField(source="author.username", read_only=True, default=None)

    class Meta:
        model = Post
        fields = [
            "id", "workspace", "category", "author", "author_username", "title", "slug",
            "content", "excerpt", "featured", "status", "published_at",
            "created_at", "updated_at",
        ]
        read_only_fields = ["workspace", "slug", "author", "created_at", "updated_at"]


# Billing

class PlanSerializer(serializers.ModelSerializer):
    class Meta:
        model = Plan
        fields = [
            "id", "name", "price_monthly", "max_products", "max_posts",
            "max_pages", "max_users", "max_api_requests_per_month", "active",
        ]


class SubscriptionSerializer(serializers.ModelSerializer):
    plan_name = serializers.CharField(source="plan.name", read_only=True)

    class Meta:
        model = Subscription
        fields = [
            "id", "plan", "plan_name", "status", "stripe_customer_id",
            "stripe_subscription_id", "current_period_end", "created_at", "updated_at",
        ]
        read_only_fields = [
            "stripe_customer_id", "stripe_subscription_id",
            "current_period_end", "created_at", "updated_at",
        ]


class APIKeySerializer(serializers.ModelSerializer):
    class Meta:
        model = APIKey
        fields = ["id", "workspace", "name", "key", "active", "last_used_at", "created_at", "updated_at"]
        read_only_fields = ["workspace", "key", "last_used_at", "created_at", "updated_at"]


# Bookings

class AvailabilitySerializer(serializers.ModelSerializer):
    class Meta:
        model = Availability
        fields = ["id", "day_of_week", "start_time", "end_time", "created_at", "updated_at"]
        read_only_fields = ["created_at", "updated_at"]


class AvailabilityOverrideSerializer(serializers.ModelSerializer):
    class Meta:
        model = AvailabilityOverride
        fields = ["id", "date", "is_closed", "start_time", "end_time", "created_at", "updated_at"]
        read_only_fields = ["created_at", "updated_at"]


class ServiceCategorySerializer(serializers.ModelSerializer):
    class Meta:
        model = ServiceCategory
        fields = ["id", "workspace", "name", "slug", "created_at", "updated_at"]
        read_only_fields = ["workspace", "created_at", "updated_at"]


class ServiceSerializer(serializers.ModelSerializer):
    availabilities = AvailabilitySerializer(many=True, read_only=True)
    landing_page_id = serializers.SerializerMethodField()

    class Meta:
        model = Service
        fields = [
            "id", "workspace", "category", "name", "slug", "subtitle", "description",
            "short_description", "price", "price_max", "price_type",
            "duration_minutes", "buffer_minutes", "capacity", "status",
            "locale", "translation_group",
            "auto_confirm", "hero_image",
            "availabilities", "landing_page_id", "created_at", "updated_at",
        ]
        read_only_fields = ["workspace", "created_at", "updated_at"]

    def get_landing_page_id(self, obj):
        page = obj.linked_pages.filter(locale=obj.locale).first()
        return page.id if page else None


class AppointmentSerializer(serializers.ModelSerializer):
    service_name = serializers.CharField(source="service.name", read_only=True)

    class Meta:
        model = Appointment
        fields = [
            "id", "workspace", "service", "service_name", "customer_name", "customer_email",
            "customer_phone", "starts_at", "ends_at", "status", "notes",
            "created_at", "updated_at",
        ]
        read_only_fields = ["workspace", "ends_at", "created_at", "updated_at"]


class PublicBookingSerializer(serializers.ModelSerializer):
    """Serializer for public booking endpoint — no tenant field exposed."""

    class Meta:
        model = Appointment
        fields = [
            "id", "service", "customer_name", "customer_email",
            "customer_phone", "starts_at", "ends_at", "status", "notes",
        ]
        read_only_fields = ["ends_at", "status"]


# Public API — strip internal ids, use slugs for navigable FKs.
#
# Design: public responses never expose primary keys or internal FKs.
# Dynamic block content (service_list, booking, service_detail) gets
# rewritten at serialization time — DB storage keeps ids, only the
# public payload is translated to slugs.


def _service_translations(service):
    siblings = Service.objects.filter(
        workspace=service.workspace,
        translation_group=service.translation_group,
        status="active",
    ).exclude(pk=service.pk).values("locale", "slug")
    return list(siblings)


def _page_translations(page):
    siblings = Page.objects.filter(
        workspace=page.workspace,
        translation_group=page.translation_group,
        status="active",
    ).exclude(pk=page.pk).values("locale", "slug")
    return list(siblings)


class PublicServiceListSerializer(serializers.ModelSerializer):
    category_slug = serializers.CharField(source="category.slug", read_only=True, default=None)
    category_name = serializers.CharField(source="category.name", read_only=True, default=None)

    class Meta:
        model = Service
        fields = [
            "name", "slug", "subtitle", "short_description",
            "price", "price_max", "price_type",
            "duration_minutes", "hero_image",
            "category_slug", "category_name",
        ]


class PublicServiceDetailSerializer(serializers.ModelSerializer):
    category_slug = serializers.CharField(source="category.slug", read_only=True, default=None)
    category_name = serializers.CharField(source="category.name", read_only=True, default=None)
    landing_page_slug = serializers.SerializerMethodField()
    translations = serializers.SerializerMethodField()

    class Meta:
        model = Service
        fields = [
            "name", "slug", "subtitle", "description", "short_description",
            "price", "price_max", "price_type",
            "duration_minutes", "buffer_minutes", "capacity", "locale",
            "hero_image",
            "category_slug", "category_name",
            "landing_page_slug", "translations",
        ]

    def get_landing_page_slug(self, obj):
        page = obj.linked_pages.filter(locale=obj.locale, status="active").first()
        return page.slug if page else None

    def get_translations(self, obj):
        return _service_translations(obj)


class PublicBlockSerializer(serializers.ModelSerializer):
    """Public block payload — no id. Dynamic-block content is rewritten
    so FK ids (service_id, category_id) become slugs at serialization time.
    """
    content = serializers.SerializerMethodField()

    class Meta:
        model = PageBlock
        fields = ["block_type", "content", "image", "order"]

    def get_content(self, obj):
        raw = dict(obj.content or {})
        if obj.block_type == "service_list":
            category_id = raw.pop("category_id", None)
            if category_id is not None:
                cat = ServiceCategory.objects.filter(pk=category_id).only("slug").first()
                raw["category_slug"] = cat.slug if cat else None
        elif obj.block_type == "booking":
            service_id = raw.pop("service_id", None)
            if service_id is not None:
                svc = Service.objects.filter(pk=service_id).only("slug").first()
                raw["service_slug"] = svc.slug if svc else None
        elif obj.block_type == "service_detail":
            # Materialize the page's linked service inline so the consumer
            # has everything to render the card in one round-trip.
            page = obj.page
            svc = page.linked_service
            if svc is not None:
                raw["service"] = {
                    "slug": svc.slug,
                    "name": svc.name,
                    "subtitle": svc.subtitle,
                    "short_description": svc.short_description,
                    "price": str(svc.price) if svc.price is not None else None,
                    "price_max": str(svc.price_max) if svc.price_max is not None else None,
                    "price_type": svc.price_type,
                    "duration_minutes": svc.duration_minutes,
                    "hero_image": svc.hero_image.url if svc.hero_image else "",
                }
            else:
                raw["service"] = None
        return raw


class PublicPageSerializer(serializers.ModelSerializer):
    parent_slug = serializers.CharField(source="parent.slug", read_only=True, default=None)
    linked_service_slug = serializers.CharField(source="linked_service.slug", read_only=True, default=None)
    blocks = PublicBlockSerializer(many=True, read_only=True)
    translations = serializers.SerializerMethodField()

    class Meta:
        model = Page
        fields = [
            "type", "title", "slug", "subtitle", "description", "short_description",
            "locale", "meta_title", "meta_description",
            "parent_slug", "linked_service_slug",
            "blocks", "translations",
        ]

    def get_translations(self, obj):
        return _page_translations(obj)


class PublicPageListSerializer(serializers.ModelSerializer):
    parent_slug = serializers.CharField(source="parent.slug", read_only=True, default=None)

    class Meta:
        model = Page
        fields = [
            "type", "title", "slug", "subtitle", "short_description",
            "locale", "parent_slug",
        ]
