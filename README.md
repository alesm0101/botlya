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
