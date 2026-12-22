# Deploying Botlya

Production runs on a single VPS with Docker Compose (`docker-compose.prod.yml`). Plan and rationale: `docs/plans/123nx3kx48w.md`.

```
Internet ─HTTPS─▶ caddy ─┬─▶ /api/*, /accounts/*, /hijack/*, /<admin slug>/*  → backend (gunicorn)
                         ├─▶ /static/*  → collected Django static (admin)
                         ├─▶ /media/*   → uploads volume
                         └─▶ everything else → built SPA (index.html fallback)
backend ─▶ db (postgres:17, no published port)
host cron ─▶ backup (nightly) · purge_deleted (daily) · purge_orphan_media (weekly)
```

| Piece | Where |
|---|---|
| Compose stack | `docker-compose.prod.yml` (project name `botlya-prod`) |
| Backend image | `backend/Dockerfile` target `prod` (gunicorn, non-root); entrypoint `backend/docker-entrypoint.sh` |
| Edge image | `deploy/caddy/Dockerfile` (builds the SPA) + `deploy/caddy/Caddyfile` |
| Config | `.env.prod` on the server (template: `.env.prod.example`) |
| Server setup | `deploy/bootstrap.sh` (once), `deploy/deploy.sh` (every deploy) |
| Scheduled jobs | `deploy/crontab` → `/etc/cron.d/botlya`, logs in `/var/log/botlya/` |
| Backups | `deploy/backup.sh` (`backup` service, `ops` profile) |

---

## 1. Provision the server (Hetzner Cloud)

Prices below were checked in December 2026 (excl. VAT); confirm them in the Hetzner Console.

1. **Server**: Cloud → *Add server*. Location Germany (FSN1/NBG1) or Finland (HEL1); image **Ubuntu 24.04 or 26.04**; type **at least 2 GB RAM** (e.g. CPX12, 1 vCPU / 2 GB — 1 GB is not enough for Postgres + gunicorn + the frontend build; set `GUNICORN_WORKERS=2` on 1 vCPU). To grow later use *Rescale* with **CPU and RAM only**: a resized disk can't be shrunk, so it blocks moving back to a smaller plan.
2. **SSH key**: add your public key (`cat ~/.ssh/id_ed25519.pub`; create one with `ssh-keygen -t ed25519` if needed). Don't set a root password.
3. **Firewall** (Hetzner Cloud Firewall, in addition to `ufw`): inbound TCP 22, 80, 443 and UDP 443; everything else denied.
4. **Backups (optional, paid)**: Hetzner server backups cost a flat **20 % of the server price** per month (7 daily slots; e.g. ~€2.30/month on a €11.48 CPX12). They are a whole-disk safety net for restoring the machine, not a replacement for the off-server backups in step 3 — the server itself can be rebuilt with `bootstrap.sh` + `deploy.sh`. Fine to skip at first; they can be enabled later from the server's *Backups* tab.
5. Note the server's IPv4 (and IPv6) address.

## 2. DNS (IONOS)

The app (dashboard SPA + API, same origin) lives on **`app.botlya.com`** (`SITE_DOMAIN`). `botlya.com` is the product site (task `86c96wn9g`); until it exists, `botlya.com` and `www.botlya.com` point here too and Caddy redirects them to the app (`REDIRECT_HOSTS`).

In the IONOS DNS panel for `botlya.com` (the host field takes only the part before `.botlya.com`):

| Type | Host | Value |
|---|---|---|
| A | `app` | server IPv4 |
| A | `@` | server IPv4 (while `botlya.com` redirects to the app) |
| A | `www` | server IPv4 (same) |
| AAAA | any of the above | server IPv6 (optional; only if the server's IPv6 is reachable) |

When the product site is hosted elsewhere: point `@`/`www` there, empty `REDIRECT_HOSTS` in `.env.prod` and redeploy.

Leave the Resend records (`send.mail`, `resend._domainkey.mail`, `_dmarc`) as they are. Check propagation before the first deploy — Caddy needs it to get the certificate:

```sh
dig +short app.botlya.com
dig +short botlya.com
dig +short www.botlya.com
```

## 3. Off-server backup bucket

An off-server copy is **required** (it is the only copy of the data that survives losing the server), but it **doesn't have to cost anything**: any private S3-compatible bucket works, plus an access key limited to it.

| Provider | Cost (checked December 2026, confirm before relying on it) |
|---|---|
| **Cloudflare R2** (recommended; the example in `.env.backup.example`) | Free tier covers small backups; no egress fees |
| Backblaze B2 | Free tier covers small backups; then pay per GB |
| Hetzner Object Storage | Paid: base **€6.49/month excl. VAT**, billed hourly while at least one bucket exists (even empty); includes 1 TB storage + 1 TB egress |

The endpoint, keys and **encryption passwords** go in `.env.backup` on the server (template `.env.backup.example`), which only the backup job reads. Uploads are encrypted and authenticated with rclone `crypt`: the provider can't read the dumps and nobody can plant a modified one. **Save both crypt passwords in your password manager** — without them the off-site copies can't be restored. Without `.env.backup`, backups live only on the server's disk (the job warns every night).

## 4. Bootstrap the server (once)

From your machine:

```sh
scp deploy/bootstrap.sh deploy/crontab deploy/logrotate root@<server-ip>:/root/
ssh root@<server-ip> 'sh /root/bootstrap.sh'
```

It creates the `deploy` user (sudo + docker, your SSH key), disables password and root SSH login (and verifies the effective sshd config), enables `ufw` (22/80/443), unattended security upgrades, fail2ban, 2 GB swap, installs Docker + compose plugin, creates `/opt/botlya` and installs the cron + logrotate files. Re-running it is safe.

**Keep the root session open** and check in a new terminal that `ssh deploy@<server-ip>` works before closing it.

## 5. First deploy

As `deploy` on the server:

```sh
# Repo access: a read-only deploy key (GitHub → repo → Settings → Deploy keys)
ssh-keygen -t ed25519 -f ~/.ssh/github_deploy -N ""
cat ~/.ssh/github_deploy.pub          # add it as a read-only deploy key
printf 'Host github.com\n  IdentityFile ~/.ssh/github_deploy\n' >> ~/.ssh/config

git clone git@github.com:<owner>/botlya.git /opt/botlya
cd /opt/botlya
cp .env.prod.example .env.prod && chmod 600 .env.prod
nano .env.prod                        # replace every CHANGE_ME
cp .env.backup.example .env.backup && chmod 600 .env.backup
nano .env.backup                      # bucket keys + obscured crypt passwords (step 3)
```

Secrets: generate each with `openssl rand -base64 48 | tr -d '/+=' | cut -c1-50`. `POSTGRES_PASSWORD` must match the password inside `DATABASE_URL`. `DJANGO_ADMIN_URL`: 12+ letters/digits/`-`/`_` ending with `/` (deploy check `core.E006`). `FRONTEND_URL` must be `https://` + `SITE_DOMAIN` (deploy.sh refuses otherwise).

Then:

```sh
./deploy/deploy.sh
```

It builds the images, starts `db`, runs the **release step** in a one-off backend container (`check --deploy --fail-level ERROR`, `migrate`, `createcachetable`, `collectstatic`), then starts `backend` (gunicorn) and `caddy` (gets the Let's Encrypt certificate) and waits until both are healthy. A failing check or migration stops the deploy before any new code serves traffic. The HSTS warning (`security.W004`) is expected until step 7.

Smoke test: `https://app.botlya.com` loads the login page; `http://app.botlya.com`, `https://botlya.com` and `https://www.botlya.com` redirect to `https://app.botlya.com`.

### First superuser

```sh
cd /opt/botlya
C="docker compose -f docker-compose.prod.yml --env-file .env.prod"
$C exec backend python manage.py createsuperuser
```

With `STAFF_REQUIRE_2FA`/`ADMIN_REQUIRE_2FA` on, log in through the SPA, enroll TOTP (the activation link for platform accounts arrives by email — this confirms Resend works), then the admin at `https://app.botlya.com/<DJANGO_ADMIN_URL>` accepts you.

### Google OAuth

Google Cloud Console → Credentials → the OAuth client → *Authorized redirect URIs*: add `https://app.botlya.com/accounts/google/login/callback/` (and `https://app.botlya.com` under *Authorized JavaScript origins*).

### Verify backups

```sh
$C run --rm backup
```

It must end with `done` (not the `BACKUP_REMOTE is not set` warning). The bucket shows `botlya/<timestamp>/` with `db.dump`, `media.tar.gz`, `SHA256SUMS` — encrypted (downloading them directly from the provider gives ciphertext; restores go through rclone, below).

## 6. Regular deploys

```sh
ssh deploy@<server-ip> /opt/botlya/deploy/deploy.sh
```

Pulls `main` (fast-forward only), rebuilds, runs the release step while the previous release keeps serving, restarts what changed (`--wait` until healthy), prunes old images and re-installs cron/logrotate from the repo. Downtime is the few seconds the backend container takes to restart.

**Migrations run while the previous release is still live**, so they must be backward compatible with it: add columns/tables first, remove them in a later release.

**Rollback**: `git -C /opt/botlya checkout <previous-sha>` then `$C build && $C up -d --wait`. Migrations are not reversed automatically — check before rolling back past a migration.

## 7. Enable HSTS (after HTTPS is verified)

Once `https://app.botlya.com` works end to end, set in `.env.prod` `SECURE_HSTS_SECONDS=3600`, redeploy, and after a few days raise it to `31536000`. Browsers remember HSTS: don't enable it before HTTPS is solid. Keep `SECURE_HSTS_INCLUDE_SUBDOMAINS` off unless every `*.botlya.com` host serves HTTPS (Django's header covers the app host only; the product site sets its own).

## Scheduled jobs

`/etc/cron.d/botlya` (UTC):

| When | Job | Log |
|---|---|---|
| Daily 03:00 | `backup` (DB + media, encrypted off-server copy) | `/var/log/botlya/backup.log` |
| Daily 03:30 | `purge_deleted` | `/var/log/botlya/purge_deleted.log` |
| Daily 03:45 | `clearsessions` + `prune_expired_sessions` | `/var/log/botlya/sessions.log` |
| Sunday 04:00 | `purge_orphan_media` | `/var/log/botlya/purge_orphan_media.log` |

## Backups

Each run writes `/backups/<UTC timestamp>/` in the `backups` volume: `db.dump` (`pg_dump -Fc`), `media.tar.gz`, `SHA256SUMS`. The newest `BACKUP_KEEP_LOCAL` (7) are kept locally (unencrypted: same server as the database). Each is uploaded through the crypt remote, verified with `rclone cryptcheck`, and remote backups older than `BACKUP_RETENTION_DAYS` (30) are deleted — only the timestamped folders. Stricter option: `BACKUP_REMOTE_PRUNE=false` plus a bucket lifecycle rule and a key without delete rights, so a compromised server can't wipe the off-site copies (see `.env.backup.example`).

### Restore

On a new server, recreate `.env.backup` first (the crypt passwords from your password manager).

```sh
cd /opt/botlya
C="docker compose -f docker-compose.prod.yml --env-file .env.prod"

# 1. Pick a backup (local, or download + decrypt one from the bucket)
$C run --rm backup sh -c 'ls /backups; rclone lsf "$BACKUP_REMOTE"'
$C run --rm backup sh -c 'rclone copy "${BACKUP_REMOTE}<stamp>" /backups/<stamp>'

# 2. Verify it
$C run --rm backup sh -c 'cd /backups/<stamp> && sha256sum -c SHA256SUMS'

# 3. Stop traffic to the app
$C stop caddy backend

# 4. Database (drops and recreates the objects in the dump)
$C run --rm backup sh -c \
  'pg_restore --clean --if-exists --no-owner -d "$DATABASE_URL" /backups/<stamp>/db.dump'

# 5. Media (replaces the uploads volume content)
$C run --rm -v botlya-prod_media:/restore-media backup sh -c \
  'find /restore-media -mindepth 1 -delete && tar -xzf /backups/<stamp>/media.tar.gz -C /tmp && cp -a /tmp/media/. /restore-media/'

# 6. Start again
$C up -d --wait
```

Practise a restore on a throwaway database now and then (`createdb restoretest` in the `db` container, `pg_restore -d …/restoretest`, then `dropdb`).

## Operations cheat sheet

Every compose command needs `--env-file .env.prod` (it fills the `${…}` in `docker-compose.prod.yml`; without it compose stops with "required variable … is missing").

```sh
cd /opt/botlya
C="docker compose -f docker-compose.prod.yml --env-file .env.prod"
$C ps                                  # status
$C logs -f --tail=100 backend          # app logs (also: caddy, db)
$C exec backend python manage.py shell # Django shell
$C exec db psql -U botlya -d botlya    # database
$C up -d                               # after editing .env.prod (recreates what changed)
```

## Troubleshooting

- **No certificate / `ERR_SSL_PROTOCOL_ERROR`**: DNS doesn't point to the server yet, or ports 80/443 are closed (Hetzner firewall *and* `ufw`). `$C logs caddy` shows the ACME error. Let's Encrypt rate-limits repeated failures — fix DNS first.
- **Redirect loop**: `TRUST_X_FORWARDED_FOR` is off while `SECURE_SSL_REDIRECT` is on; keep `DRF_NUM_PROXIES=1` + `TRUST_X_FORWARDED_FOR=true`.
- **400 Bad Request**: the domain is missing from `DJANGO_ALLOWED_HOSTS` (deploy check `core.E007`).
- **CSRF failures on login**: `FRONTEND_URL` must be exactly `https://app.botlya.com` (it sets the trusted origin).
- **Admin 404**: `DJANGO_ADMIN_URL` must end with `/`; Caddy and Django read the same variable — `$C up -d` after changing it.
- **Emails not arriving**: the release step fails with `core.E005` if the backend is still the console; check Resend → Emails and the backend logs (`Failed to send email`).
- **Deploy stops at "release"**: the previous release is still serving. Read the error (a deploy check or a migration), fix, re-run `deploy.sh`.
- **Frontend build killed (exit 137) / server sluggish during deploys**: the SPA build ran out of memory on the 2 GB host. Check swap (`free -h`), or build the Caddy image elsewhere (CI or your machine, `docker save | ssh … docker load`) — or rescale CPU/RAM.
- **Uploads fail with "file too large"**: images are capped at 10 MB by Django and 12 MB at the edge (Caddy answers a JSON 413).

## Accepted risks (single small server)

- `deploy` has passwordless sudo and is in the `docker` group: its SSH key is root-equivalent. Keep that key passphrase-protected (or on a hardware key).
- Base images are pinned by version, not by digest; `build --pull` takes the latest build of each tag (security fixes). Python's patch version floats on purpose (the Debian release is pinned).
- `deploy.sh` deploys whatever is on `main` (read-only deploy key, no commit-signature check): protect the branch on GitHub.

## Later

- **Cloudflare in front**: set `DRF_NUM_PROXIES=2` and add a `trusted_proxies` block for Cloudflare's ranges in the Caddyfile, or client IPs (throttles, axes) will be Cloudflare's.
- **Full CSP as a header**: task `86c9vwgbh` (Caddy already sends `frame-ancestors 'none'`, `X-Frame-Options`, `nosniff`, `Permissions-Policy`, COOP; `/media` has a sandboxing CSP).
- **More than one app server**: move media to S3 (`django-storages`; `purge_orphan_media` must switch to `storage.listdir`).
