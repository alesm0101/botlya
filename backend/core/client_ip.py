from django.conf import settings


def client_ip(request) -> str | None:
    """Client IP behind `DRF_NUM_PROXIES` trusted reverse proxies.

    Single source for every IP-keyed feature (django-axes lockouts, session
    list, DRF throttles use the same NUM_PROXIES). X-Forwarded-For is only
    read when `TRUST_X_FORWARDED_FOR` is on, and then from the RIGHT: each
    trusted proxy appends the address it received from, so the N-th entry
    from the right is the client as seen by the outermost trusted proxy —
    entries further left are client-supplied and forgeable.
    """
    remote = request.META.get("REMOTE_ADDR") or None
    num_proxies = settings.DRF_NUM_PROXIES
    if not (settings.TRUST_X_FORWARDED_FOR and num_proxies):
        return remote
    hops = [h.strip() for h in request.META.get("HTTP_X_FORWARDED_FOR", "").split(",") if h.strip()]
    if not hops:
        return remote
    # Same pick as DRF's throttles (`addrs[-min(num_proxies, len(addrs))]`),
    # so lockouts, throttles and the session list agree on the client IP.
    return hops[-min(num_proxies, len(hops))]


def axes_client_ip(request) -> str | None:
    """AXES_CLIENT_IP_CALLABLE (django-ipware isn't installed, so axes'
    own AXES_IPWARE_* settings would be ignored)."""
    return client_ip(request)
