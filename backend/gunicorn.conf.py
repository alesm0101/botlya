"""Gunicorn settings for the production image (docker-entrypoint.sh).

Tunables come from the environment (.env.prod); the rest is fixed here so the
security-relevant parts can't drift.
"""

import os

bind = "0.0.0.0:8000"

# gthread: a slow client or a long request (DeepL auto-translate, an image
# upload) holds one thread, not a whole process. Caddy buffers request bodies
# (request_buffers) so uploads reach gunicorn complete.
worker_class = "gthread"
workers = int(os.environ.get("GUNICORN_WORKERS", "2"))
threads = int(os.environ.get("GUNICORN_THREADS", "4"))
# Must cover the slowest legitimate request (a page auto-translated through
# DeepL makes one 30 s-timeout call per 50 strings).
timeout = int(os.environ.get("GUNICORN_TIMEOUT", "120"))
# Shorter than the compose stop_grace_period (35 s) so in-flight requests and
# queued mails finish before Docker sends SIGKILL.
graceful_timeout = 30
keepalive = 5

# Only Caddy reaches gunicorn (no published port), whatever its container IP.
forwarded_allow_ips = "*"
# ...but trust only what Caddy itself sets. Caddy overwrites X-Forwarded-Proto;
# everything else in gunicorn's defaults (X-Forwarded-Ssl, X-Forwarded-Protocol,
# and the SCRIPT_NAME / PATH_INFO forwarder headers, which would let a client
# rewrite the routed path) is ignored. Caddy also strips them.
secure_scheme_headers = {"X-FORWARDED-PROTO": "https"}
forwarder_headers = ""

accesslog = "-"
errorlog = "-"
# %(U)s is the path WITHOUT the query string: OAuth `code`/`state` and other
# tokens in query strings never reach the logs.
access_log_format = '%({x-forwarded-for}i)s %(t)s "%(m)s %(U)s %(H)s" %(s)s %(b)s %(M)sms'

# The control socket wants a writable $HOME; the app user has none.
control_socket_disable = True
