# PostgreSQL 16 + PostGIS 3 – eigenes Image, weil das verbreitete Image
# "postgis/postgis" nicht offiziell für ARM64 (Oracle Ampere A1) gebaut wird.
# Basis: offizielles postgres-Image (multi-arch: amd64 + arm64) + Debian-Paket.
FROM postgres:16-bookworm

RUN apt-get update \
    && apt-get install -y --no-install-recommends \
        postgresql-16-postgis-3 \
        postgresql-16-postgis-3-scripts \
    && rm -rf /var/lib/apt/lists/*

COPY init/ /docker-entrypoint-initdb.d/
