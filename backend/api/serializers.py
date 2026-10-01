from rest_framework import serializers

from api.fields import CappedImageField
from billing.models import APIKey, Plan, Subscription
from blog.models import Post, PostCategory, PostCategoryTranslation, PostTranslation
from bookings.models import Appointment, Availability, AvailabilityOverride
from pages.models import (
    Page,
    PageBlock,
    PageBlockGalleryImage,
    PageBlockGalleryImageTranslation,
    PageBlockTranslation,
    PageTranslation,
)
from products.models import (
    Category, CategoryTranslation, Product, ProductImage, ProductTranslation,
)
from services.models import (
    Service, ServiceCategory, ServiceCategoryTranslation, ServiceTranslation,
)
from tenants.models import Workspace


# Per-locale content models with a direct workspace FK and a `locale` field.
# Used to detect which locales hold content so the UI can block their removal.
LOCALE_CONTENT_MODELS = (
    PageTranslation,
    ServiceTranslation,
    ServiceCategoryTranslation,
    PostTranslation,
    PostCategoryTranslation,
    ProductTranslation,
    CategoryTranslation,
)


# Workspaces

class WorkspaceSerializer(serializers.ModelSerializer):
    slug = serializers.SlugField(max_length=255, required=False, allow_blank=True)
    tenant_slug = serializers.CharField(source="tenant.slug", read_only=True)
    tenant_name = serializers.CharField(source="tenant.name", read_only=True)
    locales_with_content = serializers.SerializerMethodField()

    class Meta:
        model = Workspace
        fields = [
            "id", "tenant", "tenant_slug", "tenant_name",
            "name", "slug", "active",
            "default_locale", "supported_locales", "locales_with_content",
            "created_at", "updated_at", "deleted_at",
        ]
        read_only_fields = ["tenant", "created_at", "updated_at", "deleted_at"]
        # Replace DRF's auto UniqueTogetherValidator (which emits the slug
        # collision under non_field_errors) with the field-level check below.
        validators = []

    def get_locales_with_content(self, obj) -> list[str]:
        """Locales that have at least one translation row in this workspace."""
        locales: set[str] = set()
        for model in LOCALE_CONTENT_MODELS:
            locales.update(
                model.objects.filter(workspace=obj)
                .values_list("locale", flat=True)
                .distinct()
            )
        return sorted(locales)

    def _validate_locales(self, attrs):
        if "supported_locales" not in attrs and "default_locale" not in attrs:
            return
        instance = self.instance
        supported = attrs.get(
            "supported_locales",
            instance.supported_locales if instance else [],
        )
        supported = [code for code in (supported or []) if code]
        default = attrs.get(
            "default_locale",
            instance.default_locale if instance else None,
        )
        if not supported:
            raise serializers.ValidationError(
                {"supported_locales": "At least one language is required."}
            )
        if default and default not in supported:
            raise serializers.ValidationError(
                {"default_locale": "Default language must be one of the supported languages."}
            )
        if instance is not None and "supported_locales" in attrs:
            removed = set(instance.supported_locales or []) - set(supported)
            if instance.default_locale in removed:
                raise serializers.ValidationError(
                    {
                        "supported_locales": (
                            "Cannot remove the default language. "
                            "Change the default language first."
                        )
                    }
                )
            blocked = sorted(removed & set(self.get_locales_with_content(instance)))
            if blocked:
                raise serializers.ValidationError(
                    {
                        "supported_locales": (
                            "Cannot remove language(s) with existing content: "
                            f"{', '.join(blocked)}."
                        )
                    }
                )

    def validate(self, attrs):
        attrs = super().validate(attrs)
        self._validate_locales(attrs)
        slug = attrs.get("slug")
        if not slug:
            return attrs
        tenant = self.instance.tenant if self.instance else attrs.get("tenant")
        if tenant is None:
            return attrs
        qs = Workspace.objects.filter(tenant=tenant, slug=slug)
        if self.instance is not None:
            qs = qs.exclude(pk=self.instance.pk)
        if qs.exists():
            raise serializers.ValidationError(
                {"slug": "A workspace with this slug already exists in this tenant."}
            )
        return attrs


# -------------------- Generic translation serializers --------------------

class CategoryTranslationSerializer(serializers.ModelSerializer):
    slug = serializers.SlugField(max_length=255, required=False, allow_blank=True)

    class Meta:
        model = CategoryTranslation
        fields = ["id", "locale", "slug", "name", "created_at", "updated_at"]
        read_only_fields = ["created_at", "updated_at"]


class ServiceCategoryTranslationSerializer(serializers.ModelSerializer):
    slug = serializers.SlugField(max_length=255, required=False, allow_blank=True)

    class Meta:
        model = ServiceCategoryTranslation
        fields = ["id", "locale", "slug", "name", "created_at", "updated_at"]
        read_only_fields = ["created_at", "updated_at"]


class PostCategoryTranslationSerializer(serializers.ModelSerializer):
    slug = serializers.SlugField(max_length=255, required=False, allow_blank=True)

    class Meta:
        model = PostCategoryTranslation
        fields = ["id", "locale", "slug", "name", "created_at", "updated_at"]
        read_only_fields = ["created_at", "updated_at"]


class ProductTranslationSerializer(serializers.ModelSerializer):
    slug = serializers.SlugField(max_length=255, required=False, allow_blank=True)

    class Meta:
        model = ProductTranslation
        fields = ["id", "locale", "slug", "name", "description", "created_at", "updated_at"]
        read_only_fields = ["created_at", "updated_at"]


class ServiceTranslationSerializer(serializers.ModelSerializer):
    slug = serializers.SlugField(max_length=255, required=False, allow_blank=True)

    class Meta:
        model = ServiceTranslation
        fields = [
            "id", "locale", "slug", "name", "subtitle",
            "description", "short_description", "translation_status",
            "created_at", "updated_at",
        ]
        read_only_fields = ["created_at", "updated_at"]


class PageTranslationSerializer(serializers.ModelSerializer):
    slug = serializers.SlugField(max_length=255, required=False, allow_blank=True)

    class Meta:
        model = PageTranslation
        fields = [
            "id", "locale", "slug", "title", "subtitle",
            "description", "short_description",
            "meta_title", "meta_description", "translation_status",
            "created_at", "updated_at",
        ]
        read_only_fields = ["created_at", "updated_at"]


class PostTranslationSerializer(serializers.ModelSerializer):
    slug = serializers.SlugField(max_length=255, required=False, allow_blank=True)

    class Meta:
        model = PostTranslation
        fields = ["id", "locale", "slug", "title", "content", "excerpt", "created_at", "updated_at"]
        read_only_fields = ["created_at", "updated_at"]


class PageBlockTranslationSerializer(serializers.ModelSerializer):
    class Meta:
        model = PageBlockTranslation
        fields = ["id", "locale", "content", "created_at", "updated_at"]
        read_only_fields = ["created_at", "updated_at"]


class PageBlockGalleryImageTranslationSerializer(serializers.ModelSerializer):
    class Meta:
        model = PageBlockGalleryImageTranslation
        fields = [
            "id", "locale", "alt", "caption", "link_url", "link_label",
            "created_at", "updated_at",
        ]
        read_only_fields = ["created_at", "updated_at"]

    def validate_link_url(self, value):
        # Defense in depth: the field validator already runs, but DRF
        # may run model.full_clean only via .save() validation paths.
        # Run the same allowlist here so bad schemes fail at the API edge.
        from pages.models import _validate_safe_link
        try:
            _validate_safe_link(value)
        except Exception as exc:
            raise serializers.ValidationError(str(exc))
        return value


class PageBlockGalleryImageSerializer(serializers.ModelSerializer):
    translations = PageBlockGalleryImageTranslationSerializer(many=True, read_only=True)
    # CappedImageField enforces size + single-file BEFORE Pillow opens the
    # spooled upload (otherwise the I/O is already done by the time
    # `validate_image` runs).
    image = CappedImageField(required=False, allow_null=True)

    class Meta:
        model = PageBlockGalleryImage
        fields = [
            "id", "image", "external_url", "order", "is_cover",
            "translations", "created_at", "updated_at",
        ]
        read_only_fields = ["created_at", "updated_at"]

    def validate_external_url(self, value):
        # DRF's auto-generated URLField doesn't always inherit the model's
        # custom validators. Re-run the scheme allowlist here so ftp(s) and
        # any other scheme outside http/https are rejected at the API edge.
        if value:
            from django.core.validators import URLValidator
            from django.core.exceptions import ValidationError as DjangoValidationError
            try:
                URLValidator(schemes=["http", "https"])(value)
            except DjangoValidationError as exc:
                raise serializers.ValidationError(str(exc))
        return value

    def validate(self, attrs):
        # Exactly one of image / external_url must be set on create; on
        # partial update we only enforce that we don't end up with both.
        instance = self.instance
        image = attrs.get("image", getattr(instance, "image", None))
        external = attrs.get(
            "external_url", getattr(instance, "external_url", "") if instance else "",
        )
        has_image = bool(image)
        has_external = bool(external)
        if not has_image and not has_external:
            raise serializers.ValidationError(
                "Provide either an uploaded image or an external_url.",
            )
        if has_image and has_external:
            raise serializers.ValidationError(
                "image and external_url are mutually exclusive.",
            )
        return attrs


# -------------------- Products --------------------

class CategorySerializer(serializers.ModelSerializer):
    translations = CategoryTranslationSerializer(many=True, read_only=True)

    class Meta:
        model = Category
        fields = ["id", "workspace", "order", "translations", "created_at", "updated_at"]
        read_only_fields = ["workspace", "created_at", "updated_at"]


class ProductImageSerializer(serializers.ModelSerializer):
    image = CappedImageField()

    class Meta:
        model = ProductImage
        fields = ["id", "image", "alt_text", "order", "is_cover", "created_at", "updated_at"]
        read_only_fields = ["created_at", "updated_at"]


class ProductSerializer(serializers.ModelSerializer):
    translations = ProductTranslationSerializer(many=True, read_only=True)
    images = ProductImageSerializer(many=True, read_only=True)

    class Meta:
        model = Product
        fields = [
            "id", "workspace", "category", "price", "stock", "status",
            "translations", "images", "created_at", "updated_at",
        ]
        read_only_fields = ["workspace", "created_at", "updated_at"]


# -------------------- Pages --------------------

class PageBlockSerializer(serializers.ModelSerializer):
    translations = PageBlockTranslationSerializer(many=True, read_only=True)
    gallery_images = PageBlockGalleryImageSerializer(many=True, read_only=True)
    # Hero/image blocks accept multipart `image` here; cap size + reject
    # multi-file BEFORE Pillow opens the spooled upload.
    image = CappedImageField(required=False, allow_null=True)

    class Meta:
        model = PageBlock
        fields = [
            "id", "block_type", "image", "order", "disabled_locales",
            "translations", "gallery_images", "created_at", "updated_at",
        ]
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
    translations = PageTranslationSerializer(many=True, read_only=True)
    blocks = PageBlockSerializer(many=True, read_only=True)

    class Meta:
        model = Page
        fields = [
            "id", "workspace", "type", "linked_service",
            "parent", "order", "status",
            "translations", "blocks",
            "created_at", "updated_at", "deleted_at",
        ]
        read_only_fields = ["workspace", "created_at", "updated_at", "deleted_at"]

    def validate(self, attrs):
        page_type = attrs.get("type", getattr(self.instance, "type", "page"))
        linked_service = attrs.get("linked_service", getattr(self.instance, "linked_service", None))
        if page_type == "service" and linked_service is None:
            raise serializers.ValidationError(
                {"linked_service": "A Page with type='service' must have linked_service set."}
            )
        if linked_service is not None:
            expected_workspace = (
                attrs.get("workspace")
                or getattr(self.instance, "workspace", None)
                or getattr(self.context.get("request"), "workspace", None)
            )
            if expected_workspace and linked_service.workspace_id != expected_workspace.id:
                raise serializers.ValidationError(
                    {"linked_service": "linked_service must belong to the same workspace."}
                )
            qs = Page.objects.filter(linked_service=linked_service)
            if self.instance is not None:
                qs = qs.exclude(pk=self.instance.pk)
            if qs.exists():
                raise serializers.ValidationError(
                    {"linked_service": "This service already has a landing page."}
                )
        return attrs


# -------------------- Blog --------------------

class PostCategorySerializer(serializers.ModelSerializer):
    translations = PostCategoryTranslationSerializer(many=True, read_only=True)

    class Meta:
        model = PostCategory
        fields = ["id", "workspace", "translations", "created_at", "updated_at"]
        read_only_fields = ["workspace", "created_at", "updated_at"]


class PostSerializer(serializers.ModelSerializer):
    translations = PostTranslationSerializer(many=True, read_only=True)
    author_name = serializers.SerializerMethodField()

    class Meta:
        model = Post
        fields = [
            "id", "workspace", "category", "author", "author_name",
            "featured", "status", "published_at",
            "translations",
            "created_at", "updated_at",
        ]
        read_only_fields = ["workspace", "author", "created_at", "updated_at"]

    def get_author_name(self, obj) -> str | None:
        """Author display name: full name, else username (an optional display
        handle). Never the email. Only for authenticated users: if this
        serializer is ever reused by a public or API-key endpoint, real names
        must not leak — those callers get None (expose an explicit public
        byline field instead). None when empty."""
        request = self.context.get("request")
        if request is None or not request.user.is_authenticated:
            return None
        author = obj.author
        if author is None:
            return None
        full_name = f"{author.first_name} {author.last_name}".strip()
        return full_name or author.username.strip() or None


# -------------------- Billing --------------------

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


# -------------------- Bookings --------------------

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


# -------------------- Services --------------------

class ServiceCategorySerializer(serializers.ModelSerializer):
    translations = ServiceCategoryTranslationSerializer(many=True, read_only=True)

    class Meta:
        model = ServiceCategory
        fields = ["id", "workspace", "order", "translations", "created_at", "updated_at"]
        read_only_fields = ["workspace", "created_at", "updated_at"]


class ServiceSerializer(serializers.ModelSerializer):
    availabilities = AvailabilitySerializer(many=True, read_only=True)
    translations = ServiceTranslationSerializer(many=True, read_only=True)
    landing_page_id = serializers.SerializerMethodField()
    # Same size/multi-file guard the gallery and block endpoints have.
    hero_image = CappedImageField(required=False, allow_null=True)

    class Meta:
        model = Service
        fields = [
            "id", "workspace", "category",
            "price", "price_max", "price_type",
            "duration_minutes", "buffer_minutes", "capacity", "status",
            "auto_confirm", "hero_image", "is_featured", "order",
            "translations", "availabilities", "landing_page_id",
            "created_at", "updated_at", "deleted_at",
        ]
        read_only_fields = ["workspace", "created_at", "updated_at", "deleted_at"]

    def get_landing_page_id(self, obj):
        page = obj.linked_pages.first()
        return page.id if page else None


class AppointmentSerializer(serializers.ModelSerializer):
    service_name = serializers.SerializerMethodField()

    class Meta:
        model = Appointment
        fields = [
            "id", "workspace", "service", "service_name", "customer_name", "customer_email",
            "customer_phone", "starts_at", "ends_at", "status", "notes",
            "created_at", "updated_at",
        ]
        read_only_fields = ["workspace", "ends_at", "created_at", "updated_at"]

    def get_service_name(self, obj):
        tr = obj.service.translations.first()
        return tr.name if tr else None


class PublicBookingSerializer(serializers.ModelSerializer):
    """Serializer for public booking endpoint — no tenant field exposed."""

    class Meta:
        model = Appointment
        fields = [
            "id", "service", "customer_name", "customer_email",
            "customer_phone", "starts_at", "ends_at", "status", "notes",
        ]
        read_only_fields = ["ends_at", "status"]


# -------------------- Public API --------------------
#
# Public responses never expose internal ids; slugs only for navigable FKs.
# Lookups resolve via *Translation tables; responses are flattened for the
# requested locale.

def _service_translations_siblings(service, current_locale):
    siblings = ServiceTranslation.objects.filter(service=service).exclude(locale=current_locale)
    return [{"locale": t.locale, "slug": t.slug} for t in siblings]


def _page_translations_siblings(page, current_locale):
    siblings = PageTranslation.objects.filter(page=page).exclude(locale=current_locale)
    return [{"locale": t.locale, "slug": t.slug} for t in siblings]


class PublicServiceListSerializer(serializers.Serializer):
    """Flattened public list item for a service in a given locale."""
    name = serializers.CharField()
    slug = serializers.CharField()
    subtitle = serializers.CharField()
    short_description = serializers.CharField()
    price = serializers.CharField(allow_null=True)
    price_max = serializers.CharField(allow_null=True)
    price_type = serializers.CharField(allow_blank=True)
    duration_minutes = serializers.IntegerField(allow_null=True)
    hero_image = serializers.CharField(allow_blank=True)
    category_slug = serializers.CharField(allow_null=True)
    category_name = serializers.CharField(allow_null=True)


class PublicServiceDetailSerializer(serializers.Serializer):
    name = serializers.CharField()
    slug = serializers.CharField()
    subtitle = serializers.CharField()
    description = serializers.CharField()
    short_description = serializers.CharField()
    price = serializers.CharField(allow_null=True)
    price_max = serializers.CharField(allow_null=True)
    price_type = serializers.CharField(allow_blank=True)
    duration_minutes = serializers.IntegerField(allow_null=True)
    buffer_minutes = serializers.IntegerField(allow_null=True)
    capacity = serializers.IntegerField(allow_null=True)
    locale = serializers.CharField()
    hero_image = serializers.CharField(allow_blank=True)
    category_slug = serializers.CharField(allow_null=True)
    category_name = serializers.CharField(allow_null=True)
    landing_page_slug = serializers.CharField(allow_null=True)
    translations = serializers.ListField(child=serializers.DictField())


class PublicBlockSerializer(serializers.Serializer):
    """Flattened public block payload for a given locale. No id."""
    block_type = serializers.CharField()
    content = serializers.DictField()
    image = serializers.CharField(allow_blank=True)
    order = serializers.IntegerField()


class PublicPageListSerializer(serializers.Serializer):
    type = serializers.CharField()
    title = serializers.CharField()
    slug = serializers.CharField()
    subtitle = serializers.CharField(allow_blank=True)
    short_description = serializers.CharField(allow_blank=True)
    locale = serializers.CharField()
    parent_slug = serializers.CharField(allow_null=True)


class PublicPageSerializer(serializers.Serializer):
    type = serializers.CharField()
    title = serializers.CharField()
    slug = serializers.CharField()
    subtitle = serializers.CharField(allow_blank=True)
    description = serializers.CharField(allow_blank=True)
    short_description = serializers.CharField(allow_blank=True)
    locale = serializers.CharField()
    meta_title = serializers.CharField(allow_blank=True)
    meta_description = serializers.CharField(allow_blank=True)
    parent_slug = serializers.CharField(allow_null=True)
    linked_service_slug = serializers.CharField(allow_null=True)
    blocks = PublicBlockSerializer(many=True)
    translations = serializers.ListField(child=serializers.DictField())
    fallback_locales = serializers.DictField(child=serializers.CharField())



# -------------------- Audit log --------------------

class AuditLogUserSerializer(serializers.Serializer):
    # The whole `user` is null when the actor is gone; a present user always has an id.
    id = serializers.UUIDField()
    first_name = serializers.CharField(allow_null=True)
    last_name = serializers.CharField(allow_null=True)
    username = serializers.CharField(allow_null=True)
    email = serializers.CharField(allow_null=True)


class AuditLogWorkspaceSerializer(serializers.Serializer):
    id = serializers.UUIDField(allow_null=True)
    name = serializers.CharField(allow_null=True)


class AuditLogSerializer(serializers.Serializer):
    id = serializers.UUIDField(read_only=True)
    timestamp = serializers.DateTimeField(read_only=True)
    user = serializers.SerializerMethodField()
    workspace = serializers.SerializerMethodField()
    action = serializers.CharField()
    model_name = serializers.CharField()
    object_id = serializers.CharField()
    object_repr = serializers.CharField()
    metadata = serializers.JSONField()

    def get_user(self, obj):
        if obj.user_id is None:
            return None
        u = obj.user

        def _clean(value):
            return (value or "").strip() or None

        return {
            "id": str(obj.user_id),
            "first_name": _clean(u.first_name if u else None),
            "last_name": _clean(u.last_name if u else None),
            "username": _clean(u.username if u else None),
            "email": _clean(u.email if u else None),
        }

    def get_workspace(self, obj):
        if obj.workspace_id is None:
            return None
        return {
            "id": str(obj.workspace_id),
            "name": obj.workspace.name if obj.workspace else None,
        }
