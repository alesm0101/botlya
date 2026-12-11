#!/bin/sh
# Deploy the latest main to this server. Run as `deploy` from anywhere:
#   /opt/botlya/deploy/deploy.sh
# Pulls, rebuilds images, restarts what changed (the backend migrates on
# start), prunes old images and runs Django's deploy checks.
set -eu

APP_DIR="${APP_DIR:-/opt/botlya}"
BRANCH="${DEPLOY_BRANCH:-main}"
cd "$APP_DIR"

[ -f .env.prod ] || { echo ".env.prod missing in $APP_DIR (copy .env.prod.example)." >&2; exit 1; }

COMPOSE="docker compose -f docker-compose.prod.yml"

echo "==> git pull ($BRANCH)"
git fetch --quiet origin "$BRANCH"
git checkout --quiet "$BRANCH"
git pull --ff-only --quiet origin "$BRANCH"
git log --oneline -1

echo "==> build"
$COMPOSE build --pull
$COMPOSE --profile ops build backup

echo "==> up"
$COMPOSE up -d --remove-orphans --wait

echo "==> deploy checks"
$COMPOSE exec -T backend python manage.py check --deploy --fail-level ERROR

echo "==> prune old images"
docker image prune -f >/dev/null

# Keep cron/logrotate in sync with the repo.
sudo install -m 644 deploy/crontab /etc/cron.d/botlya
sudo install -m 644 deploy/logrotate /etc/logrotate.d/botlya

echo "==> deployed $(git rev-parse --short HEAD)"
