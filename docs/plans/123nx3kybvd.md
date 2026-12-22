# Plan: Production deploy hardening (adversarial review of PR #72)

**Task ID:** 123nx3kybvd
**Branch:** 123nx3kybvd/prod-deploy-hardening
**Status:** IMPLEMENTED

## Summary

PR #72 (ticket 123nx3kx48w) added the single-VPS production stack. An adversarial review (frontend, backend, security/infra, integration) found no critical issues but several high ones. The user asked to fix **every** finding before the first production deploy. The server (Hetzner CPX12, Ubuntu 26.04) is already bootstrapped; nothing is deployed yet.

## Findings → fixes

### High
1. **DatabaseCache culls at 300 entries** (by key order) → the cache holds single-use 2FA markers, throttle history and mail caps, so key flooding could evict them. `config/cache.py` `with_db_cache_ceiling` sets `MAX_ENTRIES=1_000_000` unless `CACHE_URL` sets one. Tests.
2. **Checks and migrations ran after the new code was live** → entrypoint `release` command (`check --deploy --fail-level ERROR`, `migrate`, `createcachetable`, `collectstatic` without `--clear`); `deploy.sh` runs it as a one-off container before `up`. Migrations must be backward compatible (documented).
3. **Sync gunicorn workers, 30 s timeout** (DeepL page translation, slow uploads → 502) → `backend/gunicorn.conf.py`: gthread 2×4, timeout 120 s; Caddy `request_buffers 12MB`.
4. **Every service got the whole `.env.prod`** → per-service env: `db`/`caddy` get only their variables via compose interpolation (`--env-file .env.prod` everywhere, `:?` makes missing ones fail loudly); bucket keys moved to `.env.backup`, read only by the backup job.
5. **Missing `/assets/*` returned `index.html` with an immutable cache** → own `handle /assets/*`, real 404, immutable header only on existing files.
6. **Off-site backups unencrypted / tamperable** → rclone `crypt` remote, `cryptcheck` after upload, script refuses non-crypt remotes, prune limited to `2*Z/` folders, optional `BACKUP_REMOTE_PRUNE=false` + lifecycle rule. `.env.backup.example` (R2 by default).

### Medium
- gunicorn trusted client `SCRIPT_NAME`/`PATH_INFO`/`X-Forwarded-Ssl` with `FORWARDED_ALLOW_IPS=*` → `forwarder_headers` empty, `secure_scheme_headers` only `X-Forwarded-Proto`; Caddy strips them too.
- `/media` served with the uploader's extension from the main origin → image extensions only + sandboxing CSP.
- Cron missing `clearsessions` / `prune_expired_sessions` → daily 03:45.
- Caddy's 413 had no JSON body → `handle_errors 413` JSON with `code: request_too_large`; SPA maps it (and any bare 413) to `errors.requestTooLarge`.
- Admin static cached 7 days with unhashed names → 1 h.
- `stop_grace_period` (10 s) shorter than gunicorn graceful timeout → 35 s / 30 s.
- Floating `python:3.13-slim` could change pg_dump's major → `python:3.13-slim-trixie` + build asserts pg_dump 17; `node:22.24.0-trixie-slim`.
- Empty `DJANGO_ADMIN_URL` turned the Caddy route into `/*`; default slug not rejected → compose `:?`, deploy check `core.E006`.
- Frontend build memory on the 2 GB host → `NODE_OPTIONS=--max-old-space-size=1536`, troubleshooting entry (build elsewhere).

### Low
- Docs aligned with CPX12 (2 workers) and R2; stale collectstatic comment; ARCHITECTURE prod-cron reference for `prune_expired_sessions`.
- Healthcheck is a real HTTP request (`backend/healthcheck.py`).
- `/api` and the bare admin slug routed to Django (APPEND_SLASH redirects) instead of the SPA.
- Domain consistency: `core.E007` (`FRONTEND_URL` host in `ALLOWED_HOSTS`), deploy.sh refuses `FRONTEND_URL` ≠ `https://SITE_DOMAIN`.
- `public/robots.txt` (`Disallow: /`, private app), `<title>Botlya</title>`, `engines.node: 22.x`.
- `Permissions-Policy`, `Cross-Origin-Opener-Policy`; dotfiles hidden; access log without query strings.
- sshd drop-in renamed `00-botlya.conf`, effective config verified with `sshd -T`.
- Accepted and documented (DEPLOY.md "Accepted risks"): root-equivalent `deploy` user, tag (not digest) pinning, deploys trust `main`.

## Not changed
- `@types/node` stays 24 while builds use Node 22 (types only; aligning would churn the lockfile for no runtime effect).
- Full CSP header: still task `86c9vwgbh`.

## Validation
- Backend: 964 tests OK (10 new: E005 variants, E006, E007, cache ceiling). Frontend: lint, `tsc -b`, vitest OK (2 new 413 tests).
- Local prod smoke test (project `botlya-smoke`, `SITE_DOMAIN=localhost`): release step ran migrations; release with a console `EMAIL_BACKEND` exits 1 (E005); gunicorn `--print-config` shows gthread 2×4, timeout 120, `forwarder_headers=[]`, only `X-FORWARDED-PROTO`; healthcheck healthy; SPA `no-cache`, real asset immutable, missing asset 404; `/api` and bare admin slug 301 to Django; admin static 1 h; JSON 413 over 12 MB; `/media` png 200 with sandbox CSP, `.PDF`/`.html`/dotfiles 404; Permissions-Policy/COOP present, no `Server`; OAuth `code` absent from the access log; encrypted backup uploaded and cryptchecked, non-crypt remote refused, restore download decrypts and checksums match, a tampered file fails to decrypt; `clearsessions` + `prune_expired_sessions` run; backend stops gracefully. Stack, volumes, images and temp env files removed.
- On the server (read-only): effective sshd `passwordauthentication no`, `permitrootlogin no`; fail2ban sshd jail active; Hetzner firewall applied (SSH OK, 5432 unreachable).
