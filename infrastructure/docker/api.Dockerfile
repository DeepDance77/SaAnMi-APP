# SaAnMi APP – Backend (FastAPI). Multi-arch: läuft auf amd64 und arm64.
FROM python:3.13-slim AS base

ENV PYTHONDONTWRITEBYTECODE=1 \
    PYTHONUNBUFFERED=1 \
    PIP_NO_CACHE_DIR=1 \
    PIP_DISABLE_PIP_VERSION_CHECK=1

WORKDIR /app

# Abhängigkeiten zuerst (besseres Layer-Caching)
COPY apps/api/pyproject.toml ./
RUN mkdir app && touch app/__init__.py \
    && pip install . \
    && rm -rf app

COPY apps/api/ ./
RUN pip install --no-deps . \
    && useradd --system --uid 10001 --home /app saanmi \
    && mkdir -p /data/uploads && chown -R saanmi /data

USER saanmi
EXPOSE 8000

HEALTHCHECK --interval=30s --timeout=5s --start-period=20s --retries=3 \
  CMD python -c "import urllib.request,sys; sys.exit(0 if urllib.request.urlopen('http://127.0.0.1:8000/api/v1/health', timeout=4).status==200 else 1)"

# Beim Start: Datenbankmigrationen anwenden, dann Server starten
CMD ["sh", "-c", "alembic upgrade head && exec uvicorn app.main:app --host 0.0.0.0 --port 8000 --proxy-headers --forwarded-allow-ips='*' --workers 1"]
