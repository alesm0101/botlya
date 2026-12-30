# Botlya

Multi-tenant SaaS — Backend as a Service for websites.

## Prerequisites

- [Docker](https://docs.docker.com/get-docker/)
- [Docker Compose](https://docs.docker.com/compose/install/) (included with Docker Desktop)

### Using Colima (macOS)

When running Docker through [Colima](https://github.com/abiosoft/colima) instead of Docker Desktop, enable `mountInotify`. Colima mounts the project into its Linux VM via virtiofs, but file changes made on macOS do not raise inotify events inside the VM by default, so Vite HMR never sees your edits and the frontend keeps serving stale code. (Django's `StatReloader` polls, so the backend is unaffected.)

```bash
# Enable inotify propagation (edit ~/.colima/default/colima.yaml)
sed -i '' 's/^mountInotify: false$/mountInotify: true/' ~/.colima/default/colima.yaml

# Restart Colima to apply (containers stop briefly; volumes are kept)
colima stop && colima start

# Or, for a fresh instance
colima start --mount-inotify
```

Notes:
- Events are only forwarded for content changes; a bare `touch` does not trigger a reload.
- Right after `colima start`, the inotify daemon needs a few seconds to attach to running containers.

### Claude Code: ClickUp MCP

The ClickUp MCP server is declared in `.mcp.json` and shows up in `/mcp` for everyone, but it needs a **personal API token from the Botlya ClickUp workspace** (ClickUp → Settings → Apps → API Token). Put it in `.claude/settings.local.json` (gitignored), then restart Claude Code:

```json
{
  "env": { "CLICKUP_MCP_API_KEY": "pk_..." }
}
```

The server only reads `CLICKUP_MCP_API_KEY`, so an unrelated `CLICKUP_API_KEY` (e.g. from another ClickUp account in your shell) does not interfere. Avoid the server's global config file (`clickup-mcp set-api-key`), since it would be shared by every project on the machine.

## Getting Started

```bash
# 1. Clone the repo
git clone git@github.com:alesm0101/botlya.git
cd botlya

# 2. Create your .env file
cp .env.example .env
# Edit .env with your values

# 3. Build and start all services
docker compose up --build
```

## Services

| Service  | URL                    |
|----------|------------------------|
| Backend  | http://localhost:8000   |
| Frontend | http://localhost:5173   |
| Database | localhost:5432          |

Host ports are configurable via `POSTGRES_PORT` / `BACKEND_PORT` / `FRONTEND_PORT` (see Parallel worktrees).

## Parallel worktrees

To work on two branches at once (e.g. two Claude sessions), give each one its
own [git worktree](https://git-scm.com/docs/git-worktree) **and its own compose
stack**. Compose names the project after the folder, so each worktree gets its
own containers and its own (empty) database volume. Never run tests for a
worktree through another folder's stack — the backend container mounts the code
of the folder it was started from.

```bash
scripts/worktree.sh up 123abc/my-feature      # branch created from origin/main if new
cd ../botlya-123abc-my-feature && claude      # work there
scripts/worktree.sh down 123abc/my-feature    # stop stack, drop its volumes, remove worktree
```

Always remove worktrees with `down`: deleting the folder by hand (`rm -rf`,
`git worktree remove`) leaves its containers running and holding their ports.
`down` refuses (and stops nothing) if the worktree has uncommitted changes, and
still cleans up the stack by project name if the folder is already gone.

`up` creates the worktree, copies `.env` / `frontend/.env`, picks free host
ports (from 5433 / 8001 / 5174), sets `COMPOSE_PROJECT_NAME`, `FRONTEND_URL`
and `VITE_BACKEND_URL` to them, starts the stack and runs migrations. It prints
the URLs. The new stack has an **empty database** — create a user with
`docker compose exec backend python manage.py createsuperuser`.

Manual equivalent: `git worktree add`, copy both `.env` files, set
`POSTGRES_PORT` / `BACKEND_PORT` / `FRONTEND_PORT` / `FRONTEND_URL=http://127.0.0.1:<frontend port>`
in `.env` and `VITE_BACKEND_URL=http://127.0.0.1:<backend port>` in
`frontend/.env`, then `docker compose up -d --build` and `migrate`.

Notes:

- **Open the second stack at `127.0.0.1`, not `localhost`.** Browsers don't
  isolate cookies by port, so two stacks on `localhost` share the session and
  CSRF cookies and keep logging each other out. `127.0.0.1` is a different
  cookie host (and is already in `DJANGO_ALLOWED_HOSTS`).
- **Test databases are unique per run** (`test_<db>_<pid>`), so concurrent
  `manage.py test` runs never collide, even against the same Postgres. Set
  `TEST_DB_NAME` to pin a name when you want `--keepdb`.
- A test run killed hard (SIGKILL) leaves its `test_*` database behind; list
  and drop leftovers with:

  ```bash
  docker compose exec db psql -U botlya -d botlya -Atc "SELECT datname FROM pg_database WHERE datname LIKE 'test\_%'"
  docker compose exec db dropdb -U botlya <name>
  ```


## Frontend tests

```bash
docker compose exec frontend pnpm test            # Vitest, once (alias: test:run)
docker compose exec frontend pnpm test:watch      # watch mode
docker compose exec frontend pnpm test:coverage   # report in frontend/coverage/
```

Policy and patterns: `.claude/skills/_frontend-guide/SKILL.md` → "Tests". After a pull that changes frontend dependencies, run `docker compose up -d --build -V frontend` (always name the service) or `docker compose exec frontend pnpm install`: `node_modules` lives in an anonymous volume that a plain `--build` keeps.

## Common Commands

```bash
# Start services (detached)
docker compose up -d

# Stop services
docker compose down

# View logs
docker compose logs -f

# View logs for a specific service
docker compose logs -f backend

# Rebuild a specific service
docker compose up --build backend

# Run Django management commands
docker compose exec backend python manage.py migrate
docker compose exec backend python manage.py createsuperuser

# Access the database
docker compose exec db psql -U botlya -d botlya

# Remove all data (volumes included)
docker compose down -v
```

## Production

Production runs on a single VPS with `docker-compose.prod.yml` (Caddy + gunicorn + Postgres). See [docs/DEPLOY.md](docs/DEPLOY.md) for provisioning, deploys, backups and restore.
