#!/bin/sh
# Deploy the latest main to this server. Run as `deploy` from anywhere:
#   /opt/botlya/deploy/deploy.sh
#
# Order matters: the new image's release step (deploy checks, migrations,
# cache table, static) runs as a one-off container BEFORE the new code takes
# traffic. If it fails, the deploy stops with the previous release still
# serving. Migrations therefore run while the old code is live: keep them
# backward compatible (add first, remove in a later release).
set -eu

APP_DIR="${APP_DIR:-/opt/botlya}"
BRANCH="${DEPLOY_BRANCH:-main}"
cd "$APP_DIR"

[ -f .env.prod ] || { echo ".env.prod missing in $APP_DIR (copy .env.prod.example)." >&2; exit 1; }

COMPOSE="docker compose -f docker-compose.prod.yml --env-file .env.prod"

env_value() { sed -n "s/^$1=//p" .env.prod | tail -n 1; }

# Caddy's SITE_DOMAIN and Django's FRONTEND_URL must name the same origin
# (Django itself checks FRONTEND_URL against ALLOWED_HOSTS: core.E007).
site_domain="$(env_value SITE_DOMAIN)"
frontend_url="$(env_value FRONTEND_URL)"
if [ "$frontend_url" != "https://$site_domain" ]; then
    echo "FRONTEND_URL ($frontend_url) must be https://SITE_DOMAIN (https://$site_domain)." >&2
    exit 1
fi

echo "==> git pull ($BRANCH)"
git fetch --quiet origin "$BRANCH"
git checkout --quiet "$BRANCH"
git pull --ff-only --quiet origin "$BRANCH"
git log --oneline -1

echo "==> build"
$COMPOSE build --pull
$COMPOSE --profile ops build backup

echo "==> release (deploy checks, migrations, static) — old release still serving"
$COMPOSE up -d --wait db
$COMPOSE run --rm --no-deps backend release

echo "==> up"
$COMPOSE up -d --remove-orphans --wait

echo "==> prune old images"
docker image prune -f >/dev/null

# Keep cron/logrotate in sync with the repo.
sudo install -m 644 deploy/crontab /etc/cron.d/botlya
sudo install -m 644 deploy/logrotate /etc/logrotate.d/botlya

echo "==> deployed $(git rev-parse --short HEAD)"
