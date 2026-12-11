#!/bin/sh
# Nightly backup: Postgres dump + media archive, kept locally and copied
# off-server. Runs inside the `backup` service (backend `ops` image):
#   docker compose -f docker-compose.prod.yml run --rm backup
#
# Env (.env.prod):
#   DATABASE_URL              read by pg_dump (libpq accepts postgres:// URIs)
#   BACKUP_KEEP_LOCAL         local copies to keep (default 7)
#   BACKUP_REMOTE             rclone destination, e.g. offsite:botlya-backups
#                             (unset = local only, which is NOT a real backup)
#   BACKUP_RETENTION_DAYS     remote retention in days (default 30)
#   RCLONE_CONFIG_OFFSITE_*   rclone remote definition (see .env.prod.example)
#
# Restore: docs/DEPLOY.md → "Restore".
set -eu

: "${DATABASE_URL:?DATABASE_URL is required}"
KEEP_LOCAL="${BACKUP_KEEP_LOCAL:-7}"
RETENTION_DAYS="${BACKUP_RETENTION_DAYS:-30}"
STAMP="$(date -u +%Y%m%dT%H%M%SZ)"
ROOT=/backups
DEST="$ROOT/$STAMP"
# Written to a hidden dir first so a failed run never leaves a half backup
# that looks complete (pruning only sees finished ones).
WORK="$ROOT/.incoming-$STAMP"

log() { echo "[backup $(date -u +%H:%M:%S)] $*"; }

rm -rf "$ROOT"/.incoming-*
mkdir -p "$WORK"

log "dumping database"
# Custom format: compressed, restorable selectively with pg_restore.
pg_dump --format=custom --no-owner --no-privileges --file="$WORK/db.dump" "$DATABASE_URL"

log "archiving media"
tar -czf "$WORK/media.tar.gz" -C /app media

( cd "$WORK" && sha256sum db.dump media.tar.gz > SHA256SUMS )
mv "$WORK" "$DEST"
log "local backup ready: $DEST ($(du -sh "$DEST" | cut -f1))"

# Keep only the newest $KEEP_LOCAL local backups (timestamps sort lexically).
ls -1d "$ROOT"/2*/ 2>/dev/null | sort | head -n "-$KEEP_LOCAL" | while read -r old; do
    log "pruning local $old"
    rm -rf "$old"
done

if [ -z "${BACKUP_REMOTE:-}" ]; then
    log "WARNING: BACKUP_REMOTE is not set — backups exist ONLY on this server."
    log "WARNING: a disk or server loss would lose them. Configure it (docs/DEPLOY.md)."
    exit 0
fi

log "uploading to $BACKUP_REMOTE/$STAMP"
rclone copy "$DEST" "$BACKUP_REMOTE/$STAMP" --no-traverse

log "pruning remote backups older than ${RETENTION_DAYS}d"
rclone delete "$BACKUP_REMOTE" --min-age "${RETENTION_DAYS}d"
rclone rmdirs "$BACKUP_REMOTE" --leave-root

log "done"
