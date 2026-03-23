from rest_framework import serializers

from billing.models import APIKey, Plan, Subscription
from blog.models import Post, PostCategory
from pages.models import Page, PageBlock
from products.models import Category, Product, ProductImage


# Products

class CategorySerializer(serializers.ModelSerializer):
    class Meta:
        model = Category
        fields = ["id", "name", "slug", "created_at", "updated_at"]
        read_only_fields = ["slug", "created_at", "updated_at"]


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
            "id", "category", "name", "slug", "price", "stock",
            "description", "active", "images", "created_at", "updated_at",
        ]
        read_only_fields = ["slug", "created_at", "updated_at"]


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
            "id", "title", "slug", "subtitle", "parent", "order",
            "active", "meta_title", "meta_description", "blocks",
            "created_at", "updated_at",
        ]
        read_only_fields = ["slug", "created_at", "updated_at"]


# Blog

class PostCategorySerializer(serializers.ModelSerializer):
    class Meta:
        model = PostCategory
        fields = ["id", "name", "slug", "created_at", "updated_at"]
        read_only_fields = ["slug", "created_at", "updated_at"]


class PostSerializer(serializers.ModelSerializer):
    author_username = serializers.CharField(source="author.username", read_only=True, default=None)

    class Meta:
        model = Post
        fields = [
            "id", "category", "author", "author_username", "title", "slug",
            "content", "excerpt", "featured", "status", "published_at",
            "created_at", "updated_at",
        ]
        read_only_fields = ["slug", "author", "created_at", "updated_at"]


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
        fields = ["id", "name", "key", "active", "last_used_at", "created_at", "updated_at"]
        read_only_fields = ["key", "last_used_at", "created_at", "updated_at"]
