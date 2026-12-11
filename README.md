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
git worktree add ../botlya-feature -b <task_id>/<short-description>
cd ../botlya-feature
cp ../botlya/.env .env
cp ../botlya/frontend/.env frontend/.env
```

Pick free host ports in the worktree's `.env` and point the URLs at them:

```bash
POSTGRES_PORT=5433
BACKEND_PORT=8001
FRONTEND_PORT=5174
FRONTEND_URL=http://127.0.0.1:5174
```

and in `frontend/.env`: `VITE_BACKEND_URL=http://127.0.0.1:8001`.

```bash
docker compose up -d --build
docker compose exec backend python manage.py migrate
docker compose exec -T backend python manage.py test --noinput
```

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

- Remove a worktree when done: `docker compose down -v` inside it, then
  `git worktree remove ../botlya-feature`.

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
