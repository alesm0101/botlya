from django.conf import settings


def frontend_url(path: str) -> str:
    """Absolute SPA URL for `path` (which may include a query string).

    Unlike `urljoin(settings.FRONTEND_URL, "/x")`, keeps any path prefix in
    `FRONTEND_URL` (e.g. `https://example.com/app` -> `.../app/x`).
    """
    return f"{settings.FRONTEND_URL.rstrip('/')}/{path.lstrip('/')}"
