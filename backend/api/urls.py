from django.urls import include, path

from . import views_auth as auth_views
from . import views_2fa as twofa_views
from . import views_dashboard as dashboard_views
from . import views_public as public_views
from user_sessions import views as session_views
from drf_spectacular.views import SpectacularAPIView, SpectacularRedocView, SpectacularSwaggerView
from rest_framework.routers import DefaultRouter
from rest_framework_nested.routers import NestedDefaultRouter

from .viewsets import (
    APIKeyViewSet,
    AppointmentViewSet,
    AuditLogViewSet,
    AvailabilityOverrideViewSet,
    AvailabilityViewSet,
    CategoryTranslationViewSet,
    CategoryViewSet,
    PageBlockGalleryImageTranslationViewSet,
    PageBlockGalleryImageViewSet,
    PageBlockTranslationViewSet,
    PageBlockViewSet,
    PageTranslationViewSet,
    PageViewSet,
    PlanViewSet,
    PostCategoryTranslationViewSet,
    PostCategoryViewSet,
    PostTranslationViewSet,
    PostViewSet,
    ProductImageViewSet,
    ProductTranslationViewSet,
    ProductViewSet,
    PublicBookingViewSet,
    ServiceCategoryTranslationViewSet,
    ServiceCategoryViewSet,
    ServiceTranslationViewSet,
    ServiceViewSet,
    SubscriptionViewSet,
    WorkspaceViewSet,
)

# Products
products_router = DefaultRouter()
products_router.register("categories", CategoryViewSet, basename="product-category")
products_router.register("", ProductViewSet, basename="product")

products_categories_nested = NestedDefaultRouter(products_router, "categories", lookup="category")
products_categories_nested.register(
    "translations", CategoryTranslationViewSet, basename="product-category-translation",
)

products_nested_router = NestedDefaultRouter(products_router, "", lookup="product")
products_nested_router.register("images", ProductImageViewSet, basename="product-image")
products_nested_router.register(
    "translations", ProductTranslationViewSet, basename="product-translation",
)

# Pages
pages_router = DefaultRouter()
pages_router.register("", PageViewSet, basename="page")

pages_nested_router = NestedDefaultRouter(pages_router, "", lookup="page")
pages_nested_router.register("blocks", PageBlockViewSet, basename="page-block")
pages_nested_router.register("translations", PageTranslationViewSet, basename="page-translation")

pages_blocks_nested = NestedDefaultRouter(pages_nested_router, "blocks", lookup="block")
pages_blocks_nested.register(
    "translations", PageBlockTranslationViewSet, basename="page-block-translation",
)
pages_blocks_nested.register(
    "gallery-images", PageBlockGalleryImageViewSet, basename="page-block-gallery-image",
)

pages_gallery_nested = NestedDefaultRouter(
    pages_blocks_nested, "gallery-images", lookup="gallery_image",
)
pages_gallery_nested.register(
    "translations", PageBlockGalleryImageTranslationViewSet,
    basename="page-block-gallery-image-translation",
)

# Blog
blog_router = DefaultRouter()
blog_router.register("categories", PostCategoryViewSet, basename="post-category")
blog_router.register("posts", PostViewSet, basename="post")

blog_categories_nested = NestedDefaultRouter(blog_router, "categories", lookup="category")
blog_categories_nested.register(
    "translations", PostCategoryTranslationViewSet, basename="post-category-translation",
)

blog_posts_nested = NestedDefaultRouter(blog_router, "posts", lookup="post")
blog_posts_nested.register("translations", PostTranslationViewSet, basename="post-translation")

# Billing
billing_router = DefaultRouter()
billing_router.register("plans", PlanViewSet, basename="plan")
billing_router.register("subscription", SubscriptionViewSet, basename="subscription")
billing_router.register("api-keys", APIKeyViewSet, basename="api-key")

# Workspaces
workspaces_router = DefaultRouter()
workspaces_router.register("", WorkspaceViewSet, basename="workspace")

# Services
services_router = DefaultRouter()
services_router.register("categories", ServiceCategoryViewSet, basename="service-category")
services_router.register("", ServiceViewSet, basename="service")

services_categories_nested = NestedDefaultRouter(services_router, "categories", lookup="category")
services_categories_nested.register(
    "translations", ServiceCategoryTranslationViewSet, basename="service-category-translation",
)

services_nested_router = NestedDefaultRouter(services_router, "", lookup="service")
services_nested_router.register(
    "translations", ServiceTranslationViewSet, basename="service-translation",
)

# Bookings
bookings_router = DefaultRouter()
bookings_router.register("services", ServiceViewSet, basename="booking-service")
bookings_router.register("appointments", AppointmentViewSet, basename="appointment")
bookings_router.register("book", PublicBookingViewSet, basename="public-booking")

bookings_nested_router = NestedDefaultRouter(bookings_router, "services", lookup="service")
bookings_nested_router.register("availabilities", AvailabilityViewSet, basename="service-availability")
bookings_nested_router.register("overrides", AvailabilityOverrideViewSet, basename="service-override")

# Audit log (admin-only)
audit_router = DefaultRouter()
audit_router.register("audit-log", AuditLogViewSet, basename="audit-log")

urlpatterns = [
    # Products
    path("products/", include(products_router.urls)),
    path("products/", include(products_nested_router.urls)),
    path("products/", include(products_categories_nested.urls)),
    # Pages
    path("pages/", include(pages_router.urls)),
    path("pages/", include(pages_nested_router.urls)),
    path("pages/", include(pages_blocks_nested.urls)),
    path("pages/", include(pages_gallery_nested.urls)),
    # Blog
    path("blog/", include(blog_router.urls)),
    path("blog/", include(blog_categories_nested.urls)),
    path("blog/", include(blog_posts_nested.urls)),
    # Billing
    path("billing/", include(billing_router.urls)),
    # Services
    path("services/", include(services_router.urls)),
    path("services/", include(services_categories_nested.urls)),
    path("services/", include(services_nested_router.urls)),
    # Bookings
    path("bookings/", include(bookings_router.urls)),
    path("bookings/", include(bookings_nested_router.urls)),
    # Workspaces
    path("workspaces/", include(workspaces_router.urls)),
    # Audit log
    path("", include(audit_router.urls)),
    # Public (with locale)
    path(
        "public/<slug:tenant_slug>/<slug:workspace_slug>/<slug:locale>/services/",
        public_views.public_services_list,
        name="public-services-list-locale",
    ),
    path(
        "public/<slug:tenant_slug>/<slug:workspace_slug>/<slug:locale>/services/<slug:slug>/",
        public_views.public_service_detail,
        name="public-service-detail-locale",
    ),
    # Public (without locale — defaults to workspace default_locale)
    path(
        "public/<slug:tenant_slug>/<slug:workspace_slug>/services/",
        public_views.public_services_list,
        name="public-services-list",
    ),
    path(
        "public/<slug:tenant_slug>/<slug:workspace_slug>/services/<slug:slug>/",
        public_views.public_service_detail,
        name="public-service-detail",
    ),
    path(
        "public/<slug:tenant_slug>/<slug:workspace_slug>/services/<slug:slug>/translations/",
        public_views.public_service_translations,
        name="public-service-translations",
    ),
    # Public Pages (with locale)
    path(
        "public/<slug:tenant_slug>/<slug:workspace_slug>/<slug:locale>/pages/",
        public_views.public_pages_list,
        name="public-pages-list-locale",
    ),
    path(
        "public/<slug:tenant_slug>/<slug:workspace_slug>/<slug:locale>/pages/<slug:slug>/",
        public_views.public_page_detail,
        name="public-page-detail-locale",
    ),
    # Public Pages (without locale)
    path(
        "public/<slug:tenant_slug>/<slug:workspace_slug>/pages/",
        public_views.public_pages_list,
        name="public-pages-list",
    ),
    path(
        "public/<slug:tenant_slug>/<slug:workspace_slug>/pages/<slug:slug>/",
        public_views.public_page_detail,
        name="public-page-detail",
    ),
    path(
        "public/<slug:tenant_slug>/<slug:workspace_slug>/pages/<slug:slug>/translations/",
        public_views.public_page_translations,
        name="public-page-translations",
    ),
    # Dashboard
    path("dashboard/stats/", dashboard_views.dashboard_stats_view, name="dashboard-stats"),
    # Auth
    path("auth/login/", auth_views.login_view, name="auth-login"),
    path("auth/logout/", auth_views.logout_view, name="auth-logout"),
    path("auth/me/", auth_views.me_view, name="auth-me"),
    path("auth/locale/", auth_views.update_locale_view, name="auth-update-locale"),
    path("auth/theme/", auth_views.update_theme_view, name="auth-update-theme"),
    path("auth/csrf/", auth_views.csrf_view, name="auth-csrf"),
    path("auth/forgot-password/", auth_views.forgot_password_view, name="auth-forgot-password"),
    path("auth/reset-password/", auth_views.reset_password_view, name="auth-reset-password"),
    path("auth/change-password/", auth_views.change_password_view, name="auth-change-password"),
    path("auth/me/email/", auth_views.request_email_change_view, name="auth-request-email-change"),
    path("auth/me/email/pending/", auth_views.pending_email_view, name="auth-pending-email"),
    path("auth/me/email/resend/", auth_views.resend_email_confirmation_view, name="auth-resend-email-confirmation"),
    path("auth/email/confirm/<str:key>/", auth_views.confirm_email_view, name="auth-confirm-email"),
    path("auth/me/sessions/", session_views.list_sessions_view, name="auth-list-sessions"),
    path("auth/me/sessions/revoke-others/", session_views.revoke_other_sessions_view, name="auth-revoke-other-sessions"),
    path("auth/me/sessions/<uuid:session_id>/", session_views.revoke_session_view, name="auth-revoke-session"),
    path("auth/me/2fa/setup/", twofa_views.setup_view, name="auth-2fa-setup"),
    path("auth/me/2fa/confirm/", twofa_views.confirm_view, name="auth-2fa-confirm"),
    path("auth/me/2fa/status/", twofa_views.status_view, name="auth-2fa-status"),
    path("auth/me/2fa/disable/", twofa_views.disable_view, name="auth-2fa-disable"),
    path("auth/me/2fa/regenerate-codes/", twofa_views.regenerate_codes_view, name="auth-2fa-regenerate-codes"),
    path("auth/2fa/activate/", twofa_views.activate_view, name="auth-2fa-activate"),
    path("auth/login/otp/", twofa_views.login_otp_view, name="auth-login-otp"),
    path("auth/me/tenant/require-2fa/", twofa_views.update_tenant_require_2fa_view, name="auth-tenant-require-2fa"),
    # Team management
    path("team/", include("team.urls")),
    # Schema & Docs
    path("schema/", SpectacularAPIView.as_view(), name="schema"),
    path("docs/", SpectacularSwaggerView.as_view(url_name="schema"), name="swagger-ui"),
    path("redoc/", SpectacularRedocView.as_view(url_name="schema"), name="redoc"),
]
