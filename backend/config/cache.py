"""Cache settings helpers (imported by settings.py, so no Django imports)."""

DB_CACHE_BACKEND = "django.core.cache.backends.db.DatabaseCache"
# Django's DatabaseCache keeps at most 300 entries by default and, past that,
# deletes a third of the rows in key order (not by age). The cache holds
# security state (single-use 2FA markers, throttle history, mail caps), so
# flooding it with keys would evict that state. Expired rows are still culled.
DB_CACHE_MAX_ENTRIES = 1_000_000


def with_db_cache_ceiling(cache: dict) -> dict:
    """Raise MAX_ENTRIES on a DatabaseCache config unless it sets one already
    (e.g. CACHE_URL=dbcache://django_cache?MAX_ENTRIES=…)."""
    if cache.get("BACKEND") == DB_CACHE_BACKEND:
        cache.setdefault("OPTIONS", {}).setdefault("MAX_ENTRIES", DB_CACHE_MAX_ENTRIES)
    return cache
