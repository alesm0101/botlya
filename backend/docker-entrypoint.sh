#!/bin/sh
# Production entrypoint (backend `prod` image).
#
# `gunicorn` (the default CMD) runs the release step first when
# RUN_MIGRATIONS=1 — set only on the long-running `backend` service, so
# one-off jobs (`docker compose run --rm backend python manage.py …`) don't
# race it with migrations. Any other command is exec'd as-is.
set -eu

if [ "${1:-}" = "gunicorn" ]; then
    if [ "${RUN_MIGRATIONS:-0}" = "1" ]; then
        python manage.py migrate --noinput
        # Idempotent: creates the dbcache table (CACHE_URL=dbcache://…) if missing.
        python manage.py createcachetable
        # Refresh the shared `static` volume Caddy serves at /static/.
        python manage.py collectstatic --noinput --clear --verbosity 0
    fi
    exec gunicorn config.wsgi:application \
        --bind 0.0.0.0:8000 \
        --workers "${GUNICORN_WORKERS:-3}" \
        --timeout "${GUNICORN_TIMEOUT:-30}" \
        --access-logfile - \
        --error-logfile - \
        --no-control-socket
fi

exec "$@"
