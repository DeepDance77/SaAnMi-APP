#!/usr/bin/env bash
# =====================================================================
# SaAnMi APP – Wiederherstellung aus einem Backup-Verzeichnis
#
#   ./infrastructure/scripts/restore.sh /srv/saanmi/backups/saanmi-20261202-030000
#
# ACHTUNG: Ersetzt die aktuelle Datenbank und die hochgeladenen Dateien!
# Das Skript fragt vorher nach (überspringen mit SAANMI_RESTORE_YES=1).
#
# Ablauf:
#  1. Prüfsummen kontrollieren
#  2. Datenbank als Administrator leer neu anlegen + Erweiterungen (PostGIS …)
#  3. Daten als Anwendungsrolle einspielen (Erweiterungen aus dem Dump übersprungen)
#  4. Hochgeladene Dateien ersetzen
# Verschlüsselte Backups (*.age): geheimen Schlüssel angeben, z. B.
#   BACKUP_AGE_IDENTITY=~/saanmi-backup-key.txt ./infrastructure/scripts/restore.sh <Verzeichnis>
# Entschlüsselt wird in ein temporäres Verzeichnis (nur für dich lesbar), das danach gelöscht wird.
# Details: docs/BACKUP.md
# =====================================================================
set -euo pipefail

SRC="$(cd "${1:?Aufruf: restore.sh <Backup-Verzeichnis>}" && pwd)"
SCRIPT_DIR="$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd)"
PROJECT_DIR="$(cd "$SCRIPT_DIR/../.." && pwd)"
MODE="${SAANMI_BACKUP_MODE:-compose}"

log() { echo "[$(date '+%F %T')] $*"; }

log "Prüfe Prüfsummen …"
( cd "$SRC" && sha256sum --check --quiet SHA256SUMS ) || {
  echo "Prüfsummen stimmen NICHT – Backup beschädigt, Abbruch." >&2; exit 1; }

PLAIN=""
cleanup_plain() { [[ -n "$PLAIN" ]] && rm -rf "$PLAIN"; return 0; }
if [[ -f "$SRC/db.dump.age" ]]; then
  : "${BACKUP_AGE_IDENTITY:?Backup ist verschlüsselt – BACKUP_AGE_IDENTITY (Datei mit dem geheimen Schlüssel) angeben}"
  command -v age >/dev/null || { echo "Programm 'age' fehlt (sudo apt install age)" >&2; exit 1; }
  PLAIN="$(umask 077 && mktemp -d)"
  trap cleanup_plain EXIT
  log "Entschlüssele …"
  age -d -i "$BACKUP_AGE_IDENTITY" -o "$PLAIN/db.dump" "$SRC/db.dump.age"
  age -d -i "$BACKUP_AGE_IDENTITY" -o "$PLAIN/uploads.tar.gz" "$SRC/uploads.tar.gz.age"
  SRC="$PLAIN"
fi

if [[ "${SAANMI_RESTORE_YES:-0}" != "1" ]]; then
  read -r -p "Aktuelle Daten werden ersetzt. Fortfahren? (ja/nein) " answer
  [[ "$answer" == "ja" ]] || { echo "Abgebrochen."; exit 1; }
fi

# SQL zum Neuanlegen der Datenbank (läuft als Administrator in der Datenbank "postgres")
recreate_sql() {
  cat <<EOSQL
\\o /dev/null
SELECT pg_terminate_backend(pid) FROM pg_stat_activity WHERE datname = :'db' AND pid <> pg_backend_pid();
\\o
DROP DATABASE IF EXISTS :"db";
CREATE DATABASE :"db" OWNER :"app";
REVOKE ALL ON DATABASE :"db" FROM PUBLIC;
GRANT CONNECT, TEMPORARY ON DATABASE :"db" TO :"app";
ALTER DATABASE :"db" SET timezone TO 'UTC';
\connect :"db"
ALTER SCHEMA public OWNER TO :"app";
CREATE EXTENSION IF NOT EXISTS postgis;
CREATE EXTENSION IF NOT EXISTS pgcrypto;
CREATE EXTENSION IF NOT EXISTS citext;
EOSQL
}

# Inhaltsverzeichnis des Dumps ohne Erweiterungen (legt Schritt 2 an) und ohne die
# PostGIS-Referenztabelle spatial_ref_sys (wird von der Erweiterung selbst befüllt)
LIST="$(mktemp)"
trap 'rm -f "$LIST"; cleanup_plain' EXIT

case "$MODE" in
  compose)
    cd "$PROJECT_DIR"
    log "Stoppe Backend …"
    docker compose stop api
    docker compose exec -T db pg_restore -l < "$SRC/db.dump" | grep -v -e ' EXTENSION ' -e ' spatial_ref_sys ' > "$LIST"
    log "Lege Datenbank neu an …"
    recreate_sql | docker compose exec -T db sh -c \
      'psql -v ON_ERROR_STOP=1 -q -U "$POSTGRES_USER" -d postgres -v db="$POSTGRES_DB" -v app="$APP_DB_USER"'
    log "Spiele Daten ein …"
    docker compose cp "$LIST" db:/tmp/restore.list
    docker compose exec -T db sh -c \
      'PGPASSWORD="$APP_DB_PASSWORD" pg_restore -h 127.0.0.1 -U "$APP_DB_USER" -d "$POSTGRES_DB" --no-owner --exit-on-error -L /tmp/restore.list; rc=$?; rm -f /tmp/restore.list; exit $rc' \
      < "$SRC/db.dump"
    log "Stelle Dateien wieder her …"
    docker compose run --rm --no-deps -T --entrypoint sh api -c \
      'find /data/uploads -mindepth 1 -delete; tar -C /data -xzf -' \
      < "$SRC/uploads.tar.gz"
    log "Starte Backend …"
    docker compose start api
    ;;
  local)
    : "${RESTORE_ADMIN_URL:?RESTORE_ADMIN_URL fehlt (Admin-Verbindung zur DB 'postgres')}"
    : "${RESTORE_DATABASE_URL:?RESTORE_DATABASE_URL fehlt (Verbindung als Anwendungsrolle)}"
    : "${RESTORE_DB_NAME:?RESTORE_DB_NAME fehlt}"
    : "${RESTORE_APP_USER:?RESTORE_APP_USER fehlt}"
    : "${RESTORE_UPLOAD_PARENT:?RESTORE_UPLOAD_PARENT fehlt}"
    pg_restore -l "$SRC/db.dump" | grep -v -e ' EXTENSION ' -e ' spatial_ref_sys ' > "$LIST"
    log "Lege Datenbank neu an …"
    recreate_sql | psql -v ON_ERROR_STOP=1 -q "$RESTORE_ADMIN_URL" \
      -v db="$RESTORE_DB_NAME" -v app="$RESTORE_APP_USER"
    log "Spiele Daten ein …"
    pg_restore --dbname="$RESTORE_DATABASE_URL" --no-owner --exit-on-error -L "$LIST" "$SRC/db.dump"
    log "Stelle Dateien wieder her …"
    mkdir -p "$RESTORE_UPLOAD_PARENT"
    rm -rf "${RESTORE_UPLOAD_PARENT:?}/uploads"
    tar -C "$RESTORE_UPLOAD_PARENT" -xzf "$SRC/uploads.tar.gz"
    ;;
  *) echo "Unbekannter Modus: $MODE" >&2; exit 1 ;;
esac
log "Wiederherstellung abgeschlossen."
