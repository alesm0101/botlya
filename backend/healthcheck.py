"""Container healthcheck: the app answers HTTP (any status below 500).

A bare TCP connect only proves the gunicorn master bound the port; this proves
a worker imported Django and served a request. Sent as Caddy would (allowed
host + X-Forwarded-Proto) so SECURE_SSL_REDIRECT / ALLOWED_HOSTS don't turn it
into a redirect or a 400.
"""

import http.client
import os
import sys

host = os.environ.get("DJANGO_ALLOWED_HOSTS", "localhost").split(",")[0].strip()
try:
    conn = http.client.HTTPConnection("127.0.0.1", 8000, timeout=5)
    conn.request(
        "GET",
        "/api/auth/csrf/",
        headers={"Host": host, "X-Forwarded-Proto": "https"},
    )
    status = conn.getresponse().status
except OSError as exc:
    print(f"unhealthy: {exc}")
    sys.exit(1)
sys.exit(0 if status < 500 else 1)
