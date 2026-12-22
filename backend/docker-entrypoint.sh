#!/bin/sh
# Production entrypoint (backend `prod` image).
#
#   gunicorn  (default CMD) serve the app; settings in gunicorn.conf.py
#             (extra arguments are passed on, e.g. `gunicorn --check-config`).
#   release   one-off release step, run by deploy/deploy.sh BEFORE the new
#             image takes traffic: deploy checks, migrations, cache table,
#             static files. A failure aborts the deploy with the previous
#             release still serving.
#   anything else is exec'd as-is (manage.py commands from cron, shells).
set -eu

case "${1:-}" in
    gunicorn)
        shift
        exec gunicorn --config /app/gunicorn.conf.py "$@" config.wsgi:application
        ;;
    release)
        python manage.py check --deploy --fail-level ERROR
        python manage.py migrate --noinput
        # Idempotent: creates the dbcache table (CACHE_URL=dbcache://…) if missing.
        python manage.py createcachetable
        # Refresh the shared `static` volume Caddy serves at /static/. No
        # --clear: files are overwritten in place, so the running release
        # never serves a 404 for admin assets mid-deploy.
        python manage.py collectstatic --noinput --verbosity 0
        ;;
    *)
        exec "$@"
        ;;
esac
