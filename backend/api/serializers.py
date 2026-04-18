from rest_framework import serializers

from billing.models import APIKey, Plan, Subscription
from blog.models import Post, PostCategory
from bookings.models import Appointment, Availability, AvailabilityOverride
from services.models import Service, ServiceBlock, ServiceCategory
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


class PageSerializer(serializers.ModelSerializer):
    blocks = PageBlockSerializer(many=True, read_only=True)

    class Meta:
        model = Page
        fields = [
            "id", "workspace", "title", "slug", "subtitle", "description", "short_description",
            "parent", "order", "status", "locale", "translation_group",
            "meta_title", "meta_description", "blocks",
            "created_at", "updated_at", "deleted_at",
        ]
        read_only_fields = ["workspace", "slug", "created_at", "updated_at", "deleted_at"]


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


class ServiceBlockSerializer(serializers.ModelSerializer):
    class Meta:
        model = ServiceBlock
        fields = ["id", "block_type", "content", "image", "order", "created_at", "updated_at"]
        read_only_fields = ["created_at", "updated_at"]


class ServiceSerializer(serializers.ModelSerializer):
    availabilities = AvailabilitySerializer(many=True, read_only=True)
    blocks = ServiceBlockSerializer(many=True, read_only=True)

    class Meta:
        model = Service
        fields = [
            "id", "workspace", "category", "name", "slug", "subtitle", "description",
            "short_description", "price", "price_max", "price_type",
            "duration_minutes", "buffer_minutes", "capacity", "status",
            "locale", "translation_group",
            "auto_confirm", "hero_image", "meta_title", "meta_description",
            "availabilities", "blocks", "created_at", "updated_at",
        ]
        read_only_fields = ["workspace", "created_at", "updated_at"]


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


# Public Services

class PublicServiceListSerializer(serializers.ModelSerializer):
    category_name = serializers.CharField(source="category.name", read_only=True, default=None)

    class Meta:
        model = Service
        fields = [
            "id", "name", "slug", "subtitle", "short_description",
            "price", "price_max", "price_type",
            "duration_minutes", "hero_image", "category", "category_name",
        ]


class PublicServiceDetailSerializer(serializers.ModelSerializer):
    category_name = serializers.CharField(source="category.name", read_only=True, default=None)
    blocks = ServiceBlockSerializer(many=True, read_only=True)

    class Meta:
        model = Service
        fields = [
            "id", "name", "slug", "subtitle", "description", "short_description",
            "price", "price_max", "price_type",
            "duration_minutes", "buffer_minutes", "capacity", "locale",
            "hero_image", "meta_title", "meta_description",
            "category", "category_name", "blocks",
        ]
