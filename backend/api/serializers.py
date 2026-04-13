from rest_framework import serializers

from billing.models import APIKey, Plan, Subscription
from blog.models import Post, PostCategory
from bookings.models import Appointment, Availability, AvailabilityOverride, Service
from pages.models import Page, PageBlock, PageTemplate, PageTemplateBlock
from products.models import Category, Product, ProductImage
from tenants.models import Workspace


# Workspaces

class WorkspaceSerializer(serializers.ModelSerializer):
    class Meta:
        model = Workspace
        fields = ["id", "tenant", "name", "slug", "active", "created_at", "updated_at"]
        read_only_fields = ["tenant", "slug", "created_at", "updated_at"]


# Products

class CategorySerializer(serializers.ModelSerializer):
    class Meta:
        model = Category
        fields = ["id", "workspace", "name", "slug", "custom_page", "created_at", "updated_at"]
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
            "description", "active", "custom_page", "images", "created_at", "updated_at",
        ]
        read_only_fields = ["workspace", "slug", "created_at", "updated_at"]


# Pages

class PageBlockSerializer(serializers.ModelSerializer):
    class Meta:
        model = PageBlock
        fields = ["id", "block_type", "content", "image", "order", "created_at", "updated_at"]
        read_only_fields = ["created_at", "updated_at"]


class PageSerializer(serializers.ModelSerializer):
    blocks = PageBlockSerializer(many=True, read_only=True)

    class Meta:
        model = Page
        fields = [
            "id", "workspace", "title", "slug", "subtitle", "parent", "order",
            "active", "meta_title", "meta_description", "blocks",
            "created_at", "updated_at", "deleted_at",
        ]
        read_only_fields = ["workspace", "slug", "created_at", "updated_at", "deleted_at"]


# Page Templates

class PageTemplateBlockSerializer(serializers.ModelSerializer):
    class Meta:
        model = PageTemplateBlock
        fields = ["id", "block_type", "content", "image", "order", "created_at", "updated_at"]
        read_only_fields = ["created_at", "updated_at"]


class PageTemplateSerializer(serializers.ModelSerializer):
    blocks = PageTemplateBlockSerializer(many=True, read_only=True)

    class Meta:
        model = PageTemplate
        fields = [
            "id", "workspace", "name", "entity_type", "active", "blocks",
            "created_at", "updated_at", "deleted_at",
        ]
        read_only_fields = ["workspace", "created_at", "updated_at", "deleted_at"]

    def validate(self, attrs):
        request = self.context.get("request")
        workspace = getattr(request, "workspace", None) if request else None
        if workspace is None:
            return attrs
        entity_type = attrs.get("entity_type", getattr(self.instance, "entity_type", None))
        qs = PageTemplate.objects.filter(workspace=workspace, entity_type=entity_type)
        if self.instance:
            qs = qs.exclude(pk=self.instance.pk)
        if qs.exists():
            raise serializers.ValidationError(
                {"entity_type": "A template for this entity type already exists in this workspace."}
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


class ServiceSerializer(serializers.ModelSerializer):
    availabilities = AvailabilitySerializer(many=True, read_only=True)

    class Meta:
        model = Service
        fields = [
            "id", "workspace", "name", "slug", "description", "duration_minutes",
            "buffer_minutes", "capacity", "is_active", "auto_confirm",
            "availabilities", "created_at", "updated_at",
        ]
        read_only_fields = ["workspace", "slug", "created_at", "updated_at"]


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
