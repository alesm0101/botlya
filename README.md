# Botlya

Multi-tenant SaaS — Backend as a Service for websites.

## Prerequisites

- [Docker](https://docs.docker.com/get-docker/)
- [Docker Compose](https://docs.docker.com/compose/install/) (included with Docker Desktop)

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
