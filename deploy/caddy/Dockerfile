# Production edge image: the built SPA + Caddy (HTTPS, static, media, proxy).
# Build context: repo root (docker-compose.prod.yml).

# --- SPA build ---------------------------------------------------------------
# Exact version, like the Caddy image below (reproducible builds).
FROM node:22.24.0-trixie-slim AS spa

ENV PNPM_HOME="/pnpm"
ENV PATH="$PNPM_HOME:$PATH"
RUN corepack enable

WORKDIR /app
COPY frontend/package.json frontend/pnpm-lock.yaml frontend/pnpm-workspace.yaml ./
RUN pnpm install --frozen-lockfile

COPY frontend/ ./
# Same origin as the API: relative URLs (no VITE_BACKEND_URL), SPA at "/".
ENV VITE_BACKEND_URL="" \
    VITE_BASE_PATH="/"
# Bound the build's heap: it runs on the production host next to Postgres and
# gunicorn (2 GB RAM + 2 GB swap). If it ever needs more, build the image
# elsewhere (docs/DEPLOY.md, Troubleshooting).
ENV NODE_OPTIONS="--max-old-space-size=1536"
RUN pnpm build


# --- Caddy -------------------------------------------------------------------
FROM caddy:2.11.9-alpine

COPY deploy/caddy/Caddyfile /etc/caddy/Caddyfile
COPY --from=spa /app/dist /srv/spa
