import os
from urllib.parse import urlsplit

import environ
from pathlib import Path

from config.cache import with_db_cache_ceiling

# Build paths inside the project like this: BASE_DIR / 'subdir'.
BASE_DIR = Path(__file__).resolve().parent.parent

# Environment
env = environ.Env(
    DJANGO_DEBUG=(bool, False),
    DJANGO_ALLOWED_HOSTS=(list, []),
)

# SECURITY WARNING: keep the secret key used in production secret!
SECRET_KEY = env("DJANGO_SECRET_KEY")

# SECURITY WARNING: don't run with debug turned on in production!
DEBUG = env("DJANGO_DEBUG")

ALLOWED_HOSTS = env("DJANGO_ALLOWED_HOSTS")


# Application definition

INSTALLED_APPS = [
    "django.contrib.admin",
    "django.contrib.auth",
    "django.contrib.contenttypes",
    "django.contrib.sessions",
    "django.contrib.messages",
    "django.contrib.staticfiles",
    "django.contrib.postgres",
    # Third party
    "rest_framework",
    "drf_spectacular",
    "rest_framework_nested",
    "axes",
    "django_otp",
    "django_otp.plugins.otp_totp",
    "django_otp.plugins.otp_static",
    "allauth",
    "allauth.account",
    "allauth.socialaccount",
    "allauth.socialaccount.providers.google",
    "hijack",
    "hijack.contrib.admin",
    # Local
    "core",
    "tenants",
    "accounts",
    "products",
    "blog",
    "pages",
    "api",
    "billing",
    "bookings",
    "services",
    "user_sessions",
    "team",
]

SITE_ID = 1

AUTH_USER_MODEL = "accounts.User"

AUTHENTICATION_BACKENDS = [
    "axes.backends.AxesStandaloneBackend",
    "django.contrib.auth.backends.ModelBackend",
    "allauth.account.auth_backends.AuthenticationBackend",
]

MIDDLEWARE = [
    "django.middleware.security.SecurityMiddleware",
    "django.contrib.sessions.middleware.SessionMiddleware",
    "django.middleware.common.CommonMiddleware",
    "django.middleware.csrf.CsrfViewMiddleware",
    "django.contrib.auth.middleware.AuthenticationMiddleware",
    # Adds request.user.is_verified() (2FA verified in this session); used by
    # the OTP-protected Django admin (ADMIN_REQUIRE_2FA).
    "django_otp.middleware.OTPMiddleware",
    # django-hijack must come AFTER AuthenticationMiddleware so request.user is
    # already resolved to the hijacked target by the time TenantMiddleware
    # below derives `request.tenant` from `active_workspace` / TenantMembership.
    "hijack.middleware.HijackUserMiddleware",
    "tenants.middleware.TenantMiddleware",
    # Touches UserSession.last_activity_at on authenticated requests with a
    # 60s in-process throttle. Must come AFTER AuthenticationMiddleware so
    # request.user is resolved.
    "user_sessions.middleware.UserSessionActivityMiddleware",
    "django.contrib.messages.middleware.MessageMiddleware",
    "django.middleware.clickjacking.XFrameOptionsMiddleware",
    "allauth.account.middleware.AccountMiddleware",
    "axes.middleware.AxesMiddleware",
]

ROOT_URLCONF = "config.urls"

TEMPLATES = [
    {
        "BACKEND": "django.template.backends.django.DjangoTemplates",
        "DIRS": [BASE_DIR / "templates"],
        "APP_DIRS": True,
        "OPTIONS": {
            "context_processors": [
                "django.template.context_processors.request",
                "django.contrib.auth.context_processors.auth",
                "django.contrib.messages.context_processors.messages",
            ],
        },
    },
]

WSGI_APPLICATION = "config.wsgi.application"


# Database

DATABASES = {
    "default": env.db("DATABASE_URL"),
}

# Test database name, used only when the test runner creates it. Default is
# unique per process so concurrent `manage.py test` runs against the same
# Postgres (parallel worktrees / sessions) never share — and clobber — one DB.
# Set TEST_DB_NAME to pin a stable name (needed for `--keepdb` reuse).
DATABASES["default"]["TEST"] = {
    "NAME": env(
        "TEST_DB_NAME",
        default=f"test_{DATABASES['default']['NAME']}_{os.getpid()}",
    ),
}


# Password validation

AUTH_PASSWORD_VALIDATORS = [
    {"NAME": "django.contrib.auth.password_validation.UserAttributeSimilarityValidator"},
    {"NAME": "django.contrib.auth.password_validation.MinimumLengthValidator"},
    {"NAME": "django.contrib.auth.password_validation.CommonPasswordValidator"},
    {"NAME": "django.contrib.auth.password_validation.NumericPasswordValidator"},
]


# Internationalization

LANGUAGE_CODE = "en-us"

# Languages the SPA ships (frontend/src/i18n). Transactional emails are
# rendered in the recipient's language (core.mail.email_language); the API
# itself stays English (no LocaleMiddleware: the SPA localizes by `code`).
LANGUAGES = [
    ("en", "English"),
    ("es", "Español"),
    ("ca", "Català"),
]

LOCALE_PATHS = [BASE_DIR / "locale"]

TIME_ZONE = "UTC"

USE_I18N = True

USE_TZ = True


# Static files (CSS, JavaScript, Images)

STATIC_URL = "static/"
# `collectstatic` target. The production release step (docker-entrypoint.sh
# `release`, run by deploy.sh) fills it and Caddy serves the result at /static/ (Django admin assets); unused in dev,
# where runserver serves app static files directly.
STATIC_ROOT = env("STATIC_ROOT", default=str(BASE_DIR / "staticfiles"))

# Media files (uploads)

MEDIA_URL = "media/"
MEDIA_ROOT = BASE_DIR / "media"

# Upload size limits — cap the request body (including image uploads) so a
# single editor can't fill the host disk or OOM a worker by uploading huge
# files. 10 MB is comfortable for gallery / hero photos; raise per-endpoint
# if/when a real case needs it.
DATA_UPLOAD_MAX_MEMORY_SIZE = 10 * 1024 * 1024  # 10 MB request body excluding files
FILE_UPLOAD_MAX_MEMORY_SIZE = 10 * 1024 * 1024  # spool-to-disk threshold
DATA_UPLOAD_MAX_NUMBER_FILES = 20

# Hard cap per uploaded image is enforced by
# `PageBlockGalleryImageSerializer.validate_image` (and any other endpoint
# that accepts files); FILE_UPLOAD_MAX_MEMORY_SIZE is only the in-memory
# threshold, not a hard limit. Pillow's per-image MAX_IMAGE_PIXELS is set
# in `pages.apps.PagesConfig.ready()` to avoid touching PIL before Django
# is fully initialised.

# Default primary key field type

DEFAULT_AUTO_FIELD = "django.db.models.BigAutoField"

# Django REST Framework

# Number of trusted reverse proxies in front of Django (DRF throttles and
# django-axes). 0 = use REMOTE_ADDR and ignore X-Forwarded-For.
DRF_NUM_PROXIES = env.int("DRF_NUM_PROXIES", default=0)

REST_FRAMEWORK = {
    "EXCEPTION_HANDLER": "core.exceptions.exception_handler",
    "DEFAULT_PAGINATION_CLASS": "rest_framework.pagination.PageNumberPagination",
    "PAGE_SIZE": 20,
    "DEFAULT_AUTHENTICATION_CLASSES": [
        "rest_framework.authentication.SessionAuthentication",
        "billing.authentication.APIKeyAuthentication",
    ],
    "DEFAULT_THROTTLE_CLASSES": [
        "billing.throttling.PlanRateThrottle",
    ],
    "DEFAULT_THROTTLE_RATES": {
        "anon": "20/min",
        # Each public team endpoint gets its own bucket so a corporate
        # NAT churning through one of them doesn't lock everyone out
        # of the others. The confirm bucket is tighter because it's
        # the TOTP brute-force surface; the setup_token additionally
        # carries a per-token fail counter that invalidates the slot
        # after PENDING_INVITE_MAX_TOTP_FAILS wrong codes.
        "accept_invite": "10/min",
        "invite_continuation": "10/min",
        "pending_invite_setup": "10/min",
        "pending_invite_confirm": "5/min",
    },
    "DEFAULT_SCHEMA_CLASS": "drf_spectacular.openapi.AutoSchema",
    # Number of trusted reverse proxies in front of Django. 0 = use
    # REMOTE_ADDR and ignore X-Forwarded-For (which clients can forge to dodge
    # per-IP throttles). Set to the real proxy count in production.
    "NUM_PROXIES": DRF_NUM_PROXIES,
}

# drf-spectacular

SPECTACULAR_SETTINGS = {
    "TITLE": "Botlya API",
    "DESCRIPTION": "Multi-tenant Backend as a Service API",
    "VERSION": "1.0.0",
    "SERVE_INCLUDE_SCHEMA": False,
    # The schema lists the whole internal API surface: public only in dev.
    "SERVE_PERMISSIONS": (
        ["rest_framework.permissions.AllowAny"] if DEBUG else ["rest_framework.permissions.IsAdminUser"]
    ),
}

# Security headers
# `same-origin` is the Django 6 default but setting it explicitly makes
# the policy auditable and prevents accidental regressions if a future
# Django version changes the default. Stops cross-origin Referer leakage
# of secrets carried in URLs (e.g. invite tokens, password-reset keys).
SECURE_REFERRER_POLICY = "same-origin"

# Cookies only over HTTPS outside DEBUG (session + CSRF carry auth).
SESSION_COOKIE_SECURE = env.bool("SESSION_COOKIE_SECURE", default=not DEBUG)
CSRF_COOKIE_SECURE = env.bool("CSRF_COOKIE_SECURE", default=not DEBUG)
# HSTS is opt-in per deploy (it is sticky in browsers: enable once HTTPS is
# confirmed end to end). `manage.py check --deploy` warns while it's 0.
SECURE_HSTS_SECONDS = env.int("SECURE_HSTS_SECONDS", default=0)
SECURE_HSTS_INCLUDE_SUBDOMAINS = env.bool("SECURE_HSTS_INCLUDE_SUBDOMAINS", default=False)
SECURE_HSTS_PRELOAD = env.bool("SECURE_HSTS_PRELOAD", default=False)

# django-axes (brute force protection)

AXES_FAILURE_LIMIT = 5
AXES_COOLOFF_TIME = 0.5  # 30 minutes (in hours)
AXES_LOCKOUT_PARAMETERS = [["username", "ip_address"]]
AXES_RESET_ON_SUCCESS = True
AXES_LOCKOUT_CALLABLE = "api.views_auth.axes_lockout_response"

# Django Allauth

ACCOUNT_EMAIL_VERIFICATION = "none"

# django-otp admin: never render TOTP keys / QR codes / static backup tokens.
OTP_ADMIN_HIDE_SENSITIVE_DATA = True

# Shown in authenticator apps as "Botlya: <email>" (otpauth issuer + label
# prefix). Without it the entry is just the email.
OTP_TOTP_ISSUER = "Botlya"

# Require a verified 2FA (TOTP) device to use the Django admin. Off by default
# in DEBUG so local development isn't blocked; on in production. Superusers
# enroll from the SPA profile (Security → Two-factor authentication).
ADMIN_REQUIRE_2FA = env.bool("ADMIN_REQUIRE_2FA", default=not DEBUG)
# Platform staff must enroll 2FA at SPA login, and only staff with a
# confirmed device may impersonate users (core.hijack.can_hijack).
STAFF_REQUIRE_2FA = env.bool("STAFF_REQUIRE_2FA", default=ADMIN_REQUIRE_2FA)
# allauth login resolves users by email so the SPA's email-only form works
# without us having to write a custom backend or rely on a coincidence
# between username and email values.
ACCOUNT_LOGIN_METHODS = {"email"}
ACCOUNT_SIGNUP_FIELDS = ["email*", "password1*", "password2*"]
# Persist EmailConfirmation rows so we can track sent_at for the pending
# email banner and look the row up in tests. Default (HMAC) generates keys
# without a DB row, which is fine for one-shot signup flows but makes the
# email-change UX harder to introspect.
ACCOUNT_EMAIL_CONFIRMATION_HMAC = False
SOCIALACCOUNT_AUTO_SIGNUP = False
SOCIALACCOUNT_LOGIN_ON_GET = True
SOCIALACCOUNT_EMAIL_AUTHENTICATION = True
SOCIALACCOUNT_EMAIL_AUTHENTICATION_AUTO_CONNECT = True
SOCIALACCOUNT_STORE_TOKENS = False
ACCOUNT_ADAPTER = "accounts.adapter.BotlyaAccountAdapter"
SOCIALACCOUNT_ADAPTER = "accounts.adapter.BotlyaSocialAccountAdapter"
SOCIALACCOUNT_PROVIDERS = {
    "google": {
        "APP": {
            "client_id": env("GOOGLE_CLIENT_ID", default=""),
            "secret": env("GOOGLE_CLIENT_SECRET", default=""),
        },
        "SCOPE": ["profile", "email"],
        # `prompt=select_account` forces Google to always show the account
        # chooser — important when the previous attempt was rejected (e.g.
        # not_invited), so the user can try again with a different account
        # without manually logging out of Google first.
        "AUTH_PARAMS": {"access_type": "online", "prompt": "select_account"},
    },
}
# Public URL of the SPA. Used by the social-account adapter to bounce
# unknown-email Google logins back to /login with an error param. Override
# via env var in non-dev environments.
FRONTEND_URL = env("FRONTEND_URL", default="http://localhost:5173")
# Send transactional emails from a background thread (core.mail) so SMTP
# latency/failures never shape a response. Tests set it to False.
EMAIL_SEND_ASYNC = env.bool("EMAIL_SEND_ASYNC", default=True)
# Upper bound (seconds) for one SMTP conversation, so a stalled server can't
# pin the mail pool.
EMAIL_TIMEOUT = env.int("EMAIL_TIMEOUT", default=10)

# Throttles and the per-inbox password-reset cap count in the cache. LocMem
# is per process, so with several workers every limit is multiplied — use a
# shared cache in production (e.g. CACHE_URL=redis://redis:6379/1 or
# dbcache://django_cache after `manage.py createcachetable`).
# DatabaseCache gets a higher MAX_ENTRIES (config.cache: its default of 300
# would let key flooding evict the security state stored there).
CACHES = {"default": with_db_cache_ceiling(env.cache("CACHE_URL", default="locmemcache://"))}
# FRONTEND_URL may carry a path prefix (e.g. https://example.com/app); keep it
# and avoid "//" when it ends with a slash. Runtime code uses
# core.frontend.frontend_url(), which can't be imported from settings.
_FRONTEND_BASE = FRONTEND_URL.rstrip("/")
LOGIN_REDIRECT_URL = f"{_FRONTEND_BASE}/"
ACCOUNT_LOGOUT_REDIRECT_URL = f"{_FRONTEND_BASE}/login"

# Path prefix for the Django admin. Defense-in-depth on top of django-axes:
# moving the admin off the default `/admin/` slug cuts the noise from
# automated bot/scanner traffic. Production should override with a long,
# random, non-guessable value (e.g. `staff-2f7c9a1b/`). The trailing slash
# is required.
DJANGO_ADMIN_URL = env("DJANGO_ADMIN_URL", default="admin/")

# django-hijack: who can impersonate, and where to land on hijack/release.
HIJACK_PERMISSION_CHECK = "core.hijack.can_hijack"
# django-hijack v3.x reads `LOGIN_REDIRECT_URL` for acquire and
# `LOGOUT_REDIRECT_URL` for release (NOT `HIJACK_LOGIN/LOGOUT_REDIRECT_URL`
# — those don't exist in the package, despite what older docs suggest).
# `LOGIN_REDIRECT_URL` already points at the SPA above, so acquire lands
# the staff in `<FRONTEND_URL>/` as the impersonated user. After release,
# return to the Django admin user list so the staff can pick another. The
# path is derived from `DJANGO_ADMIN_URL` so it follows the configured
# admin slug (default `/admin/accounts/user/`). Our custom DRF
# `logout_view` (api/views_auth.py) doesn't read `LOGOUT_REDIRECT_URL`,
# so this setting is effectively hijack-only.
LOGOUT_REDIRECT_URL = f"/{DJANGO_ADMIN_URL}accounts/user/"

# Email. Dev defaults to the console backend (emails print to Django logs).
# Production sends through a transactional provider over SMTP (Resend:
# host smtp.resend.com, user "resend", password = API key, port 465 + SSL).
EMAIL_BACKEND = env("EMAIL_BACKEND", default="django.core.mail.backends.console.EmailBackend")
EMAIL_HOST = env("EMAIL_HOST", default="localhost")
EMAIL_PORT = env.int("EMAIL_PORT", default=25)
EMAIL_HOST_USER = env("EMAIL_HOST_USER", default="")
EMAIL_HOST_PASSWORD = env("EMAIL_HOST_PASSWORD", default="")
# Mutually exclusive: SSL for port 465 (implicit TLS), TLS for 587 (STARTTLS).
EMAIL_USE_SSL = env.bool("EMAIL_USE_SSL", default=False)
EMAIL_USE_TLS = env.bool("EMAIL_USE_TLS", default=False)
DEFAULT_FROM_EMAIL = env("DEFAULT_FROM_EMAIL", default="noreply@botlya.local")

# Throttle window for the UserSessionActivityMiddleware. Bumped writes to
# UserSession.last_activity_at are deduplicated per session inside this
# window, in-process. See user_sessions/middleware.py.
USER_SESSION_ACTIVITY_THROTTLE_SECONDS = env.int("USER_SESSION_ACTIVITY_THROTTLE_SECONDS", default=60)
# Whether to trust X-Forwarded-For when resolving the client IP for new
# UserSession rows. **Defaults to False** because clients can spoof the
# header when nothing strips it. Flip this to True ONLY when the app sits
# directly behind a proxy that overwrites/sets X-Forwarded-For (nginx,
# Cloudflare, AWS ALB, etc.). When False we fall back to REMOTE_ADDR,
# which is the immediate-peer IP — accurate when there's no proxy chain.
TRUST_X_FORWARDED_FOR = env.bool("TRUST_X_FORWARDED_FOR", default=False)

# Behind a TLS-terminating proxy, trust its scheme header so request.is_secure()
# (and the secure cookies) work. The proxy MUST overwrite X-Forwarded-Proto
# (never pass a client-sent one through), or a client could claim https.
if TRUST_X_FORWARDED_FOR:
    SECURE_PROXY_SSL_HEADER = ("HTTP_X_FORWARDED_PROTO", "https")
# Redirect plain-HTTP requests to HTTPS. Only meaningful behind the TLS proxy
# above (otherwise every request would look insecure and loop).
SECURE_SSL_REDIRECT = env.bool("SECURE_SSL_REDIRECT", default=not DEBUG and TRUST_X_FORWARDED_FOR)

# django-axes uses the project's client-IP helper (same proxy rules as DRF
# throttles and the session list). Without it, behind a proxy every client
# would share the proxy IP and anyone could lock out any account (lockout is
# username + IP). django-ipware is not installed, so AXES_IPWARE_* would be
# silently ignored.
AXES_CLIENT_IP_CALLABLE = "core.client_ip.axes_client_ip"

# CSRF

# Origin (scheme + host, no path) of the SPA, derived from FRONTEND_URL.
CSRF_TRUSTED_ORIGINS = env.list(
    "CSRF_TRUSTED_ORIGINS",
    default=["{0.scheme}://{0.netloc}".format(urlsplit(FRONTEND_URL))],
)

# Translation (DeepL)

DEEPL_API_KEY = env("DEEPL_API_KEY", default="")
os.environ.setdefault("DEEPL_API_KEY", DEEPL_API_KEY)

# Soft-delete retention window (days). After this period the `purge_deleted`
# management command hard-deletes soft-deleted rows. Used as the default for
# `--days` AND surfaced to the frontend via /api/auth/me/ so the trash UI
# countdown stays in sync with the actual policy.
PURGE_RETENTION_DAYS = env.int("PURGE_RETENTION_DAYS", default=30)
