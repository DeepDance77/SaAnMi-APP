#!/bin/bash
# Wird NUR beim allerersten Start (leeres Datenverzeichnis) ausgeführt.
#
# Sicherheitskonzept:
# - POSTGRES_USER ist der Datenbank-Administrator (Superuser) und wird nur
#   für Wartung und Backups verwendet.
# - Die Anwendung verbindet sich mit einer eigenen Rolle OHNE Superuser-Rechte
#   (APP_DB_USER). Sie besitzt nur die Anwendungsdatenbank.
# - Erweiterungen (PostGIS braucht Superuser) werden hier einmalig angelegt.
set -euo pipefail

: "${APP_DB_USER:?APP_DB_USER fehlt}"
: "${APP_DB_PASSWORD:?APP_DB_PASSWORD fehlt}"

psql -v ON_ERROR_STOP=1 \
     --username "$POSTGRES_USER" \
     --dbname "$POSTGRES_DB" \
     --set=app_user="$APP_DB_USER" \
     --set=app_password="$APP_DB_PASSWORD" \
     --set=db_name="$POSTGRES_DB" <<'EOSQL'
CREATE ROLE :"app_user" LOGIN NOSUPERUSER NOCREATEDB NOCREATEROLE PASSWORD :'app_password';
ALTER DATABASE :"db_name" OWNER TO :"app_user";
ALTER SCHEMA public OWNER TO :"app_user";
REVOKE ALL ON DATABASE :"db_name" FROM PUBLIC;
GRANT CONNECT, TEMPORARY ON DATABASE :"db_name" TO :"app_user";

CREATE EXTENSION IF NOT EXISTS postgis;
CREATE EXTENSION IF NOT EXISTS pgcrypto;
CREATE EXTENSION IF NOT EXISTS citext;
ALTER DATABASE :"db_name" SET timezone TO 'UTC';
EOSQL

echo "SaAnMi: Anwendungsrolle und Erweiterungen angelegt."
