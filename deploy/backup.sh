#!/bin/sh
# Nightly backup: Postgres dump + media archive, kept locally and copied
# off-server. Runs inside the `backup` service (backend `ops` image):
#   docker compose -f docker-compose.prod.yml run --rm backup
#
# Env (.env.prod + .env.backup, see .env.backup.example):
#   DATABASE_URL              read by pg_dump (libpq accepts postgres:// URIs)
#   BACKUP_KEEP_LOCAL         local copies to keep (default 7)
#   BACKUP_REMOTE             rclone destination, an rclone *crypt* remote,
#                             e.g. offsitecrypt: (unset = local only, which is
#                             NOT a real backup)
#   BACKUP_RETENTION_DAYS     remote retention in days (default 30)
#   BACKUP_REMOTE_PRUNE       false = never delete remotely (retention by a
#                             bucket lifecycle rule; key without delete rights)
#   BACKUP_ALLOW_UNENCRYPTED  true = accept a non-crypt BACKUP_REMOTE (don't)
#   RCLONE_CONFIG_<NAME>_*    rclone remote definitions
#
# Off-site copies are encrypted and authenticated by rclone crypt: the bucket
# provider (or anyone with the bucket keys) can neither read the dumps nor
# plant a modified one — a tampered file fails to decrypt on restore.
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

# The remote must be rclone crypt (see header).
remote_name="${BACKUP_REMOTE%%:*}"
remote_type="$(printenv "RCLONE_CONFIG_$(echo "$remote_name" | tr '[:lower:]-' '[:upper:]_')_TYPE" || true)"
if [ "$remote_type" != "crypt" ] && [ "${BACKUP_ALLOW_UNENCRYPTED:-false}" != "true" ]; then
    log "ERROR: BACKUP_REMOTE ($BACKUP_REMOTE) is not an rclone crypt remote."
    log "ERROR: refusing to upload unencrypted dumps (see .env.backup.example)."
    exit 1
fi

# "remote:" or "remote:path/" join as is; "remote:path" needs a slash.
case "$BACKUP_REMOTE" in
    *:|*/) PREFIX="$BACKUP_REMOTE" ;;
    *) PREFIX="$BACKUP_REMOTE/" ;;
esac

log "uploading to $PREFIX$STAMP"
rclone copy "$DEST" "$PREFIX$STAMP" --no-traverse
if [ "$remote_type" = "crypt" ]; then
    # Verifies the uploaded (encrypted) files against the local ones.
    rclone cryptcheck "$DEST" "$PREFIX$STAMP" --one-way
fi

if [ "${BACKUP_REMOTE_PRUNE:-true}" = "true" ]; then
    log "pruning remote backups older than ${RETENTION_DAYS}d"
    # Only this script's timestamped folders: never anything else in the bucket.
    rclone delete "$BACKUP_REMOTE" --min-age "${RETENTION_DAYS}d" --include "/2*Z/**"
    rclone rmdirs "$BACKUP_REMOTE" --leave-root
fi

log "done"
