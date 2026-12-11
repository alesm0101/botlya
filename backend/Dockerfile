# Multi-stage image.
#   dev  — local development (docker-compose.yml): runserver, source bind-mounted.
#   prod — production (docker-compose.prod.yml): gunicorn, non-root.
#   ops  — prod + rclone, for the `backup` service (deploy/backup.sh).

FROM python:3.13-slim AS base

ENV PYTHONDONTWRITEBYTECODE=1 \
    PYTHONUNBUFFERED=1

WORKDIR /app


# --- dev -------------------------------------------------------------------
FROM base AS dev

RUN apt-get update \
    && apt-get install -y --no-install-recommends \
        build-essential \
        libpq-dev \
    && rm -rf /var/lib/apt/lists/*

COPY requirements.txt .
RUN pip install --no-cache-dir -r requirements.txt

COPY . .

EXPOSE 8000

CMD ["python", "manage.py", "runserver", "0.0.0.0:8000"]


# --- prod ------------------------------------------------------------------
# Wheels are built in a throwaway stage so the runtime image carries no
# compiler toolchain.
FROM base AS wheels

RUN apt-get update \
    && apt-get install -y --no-install-recommends build-essential libpq-dev \
    && rm -rf /var/lib/apt/lists/*

COPY requirements.txt .
RUN pip wheel --no-cache-dir --wheel-dir /wheels -r requirements.txt


FROM base AS prod

# postgresql-client: pg_dump/pg_restore (major 17, matches the db image) for
# the backup service and restores.
RUN apt-get update \
    && apt-get install -y --no-install-recommends postgresql-client \
    && rm -rf /var/lib/apt/lists/*

COPY --from=wheels /wheels /wheels
RUN pip install --no-cache-dir /wheels/* && rm -rf /wheels

RUN groupadd --system app && useradd --system --gid app --home /app app

COPY --chown=app:app . .

# Mount points for named volumes. Docker seeds an empty named volume with
# the image directory's ownership, so the non-root user can write to them.
# Static files are collected at container start (docker-entrypoint.sh) into
# the shared `static` volume Caddy serves — collecting at build time would
# leave the volume stuck with the first deploy's files.
RUN mkdir -p /app/media /app/staticfiles /backups \
    && chown app:app /app/media /app/staticfiles /backups

USER app

EXPOSE 8000

ENTRYPOINT ["/app/docker-entrypoint.sh"]
CMD ["gunicorn"]


# --- ops -------------------------------------------------------------------
FROM prod AS ops

USER root
RUN apt-get update \
    && apt-get install -y --no-install-recommends rclone \
    && rm -rf /var/lib/apt/lists/*
USER app

# The backup script is mounted from the repo (deploy/backup.sh) by
# docker-compose.prod.yml, which also sets the command.
ENTRYPOINT []
