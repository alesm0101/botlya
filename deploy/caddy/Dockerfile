# Production edge image: the built SPA + Caddy (HTTPS, static, media, proxy).
# Build context: repo root (docker-compose.prod.yml).

# --- SPA build ---------------------------------------------------------------
FROM node:22-slim AS spa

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
RUN pnpm build


# --- Caddy -------------------------------------------------------------------
FROM caddy:2.11.9-alpine

COPY deploy/caddy/Caddyfile /etc/caddy/Caddyfile
COPY --from=spa /app/dist /srv/spa
