---
description: Deploys main to production (Hetzner, app.botlya.com) and verifies it is healthy. Only when the user asks to deploy.
argument-hint: "(no arguments: deploys origin/main)"
---

# Deploy

Deploys `origin/main` to the production server and checks that the new version serves correctly. Production is real: this skill only runs when the user asks to deploy (with `/_deploy` or in words), never on your own initiative nor as a step of another skill.

## Data

- Server: `deploy@37.27.222.223`, app in `/opt/botlya`.
- Compose on the server: `C="docker compose -f docker-compose.prod.yml --env-file .env.prod"` (from `/opt/botlya`).
- Script: `/opt/botlya/deploy/deploy.sh` (ff-only pull of `main`, build, release step with checks + migrations while the previous version keeps serving, `up --wait`, cron/logrotate). Details in `docs/DEPLOY.md`.
- Never show values from `.env.prod` or `.env.backup`; at most key names.

## Workflow

### 1. What is going to be deployed

1. `git fetch origin main` locally.
2. Version in production: `ssh deploy@37.27.222.223 'git -C /opt/botlya rev-parse --short HEAD'`.
3. Pending commits: `git log --oneline <live>..origin/main`.
   - If there are none: say so and stop. There is nothing to deploy.
4. Files in the range: `git diff --name-only <live>..origin/main`.
   - **Migrations** (`*/migrations/*.py`): they run while the previous version keeps serving. Read them; if any drops or renames columns or tables, or adds a `NOT NULL` without a default, **stop and ask** the user (the old version would break during the deploy). If they only add, continue.
   - `deploy/`, `docker-compose.prod.yml`, `.env.prod.example`: if `.env.prod.example` adds new keys, check that they exist in the server's `.env.prod` (names only: `grep -c '^KEY=' /opt/botlya/.env.prod`). If any is missing, stop and tell the user which one they have to add.
5. Show the user the list of commits, one line each, and continue without asking for confirmation (they already gave it by invoking the skill), except in the stop cases above.

### 2. Deploy

```
ssh deploy@37.27.222.223 /opt/botlya/deploy/deploy.sh
```

Long timeout (10 min). If it fails, go to step 4 without retrying.

### 3. Verify

Everything has to pass:

1. **Version**: the script's `==> deployed <sha>` matches `git rev-parse --short origin/main`.
2. **Services**: `ssh deploy@37.27.222.223 'cd /opt/botlya && docker compose -f docker-compose.prod.yml --env-file .env.prod ps --format "{{.Service}} {{.State}} {{.Health}}"'`: all `running`, and `healthy` those that have a healthcheck.
3. **HTTP from outside**:
   - `curl -s -o /dev/null -w '%{http_code}' https://app.botlya.com/` → `200`.
   - `curl -s -o /dev/null -w '%{http_code}' https://app.botlya.com/api/auth/csrf/` → `200`.
   - The served `index.html` references a bundle that exists: extract the `/assets/index-*.js` from the HTML and check that it returns `200`.
4. **Logs**: `... logs --since 10m backend caddy` with no new `Traceback`, `ERROR` or 5xx.
5. If the range touched something specific (emails, languages, a screen), a spot check of that same thing if it can be done without user data (e.g. `render_email` in the backend shell, or searching for a new string in the bundle).

### 4. If something fails

- **Do not fix anything on the server** (no editing files, no manual migrations, no restarting in a loop).
- If the script stopped at the release step, the previous version keeps serving: say so clearly.
- Show the script output and the last log lines of the failing service.
- Propose the cause and the fix (usually a PR). If production was left broken, propose the rollback from `docs/DEPLOY.md` (checkout of the previous sha + build + up) and **run it only if the user approves it**; warn if the range included migrations, which are not reverted on their own.

### 5. Summary

- Deployed sha and included commits.
- Result of each check from step 3.
- Warnings: applied migrations, new environment keys, what could not be checked.
