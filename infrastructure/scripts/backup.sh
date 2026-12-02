#!/usr/bin/env bash
# =====================================================================
# SaAnMi APP – Backup (Datenbank + hochgeladene Dateien)
#
# Erstellt ein Verzeichnis  $BACKUP_DIR/saanmi-YYYYmmdd-HHMMSS/  mit:
#   db.dump          – PostgreSQL-Dump (Custom-Format, komprimiert)
#   uploads.tar.gz   – Dokumente, Bilder, Profilbilder
#   SHA256SUMS       – Prüfsummen zur Kontrolle bei der Wiederherstellung
# und löscht Backups, die älter als BACKUP_RETENTION_DAYS sind.
#
# Aufruf auf dem Server (im Projektverzeichnis):
#   ./infrastructure/scripts/backup.sh
#
# Modi (SAANMI_BACKUP_MODE):
#   compose (Standard) – nutzt "docker compose exec" auf dem Server
#   local              – nutzt lokale pg_dump/Verzeichnisse (Tests/Entwicklung)
#
# Geheimnisse werden NICHT gesichert (.env bleibt außen vor) – siehe docs/BACKUP.md.
# =====================================================================
set -euo pipefail
umask 077   # Backups nur für den Eigentümer lesbar

SCRIPT_DIR="$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd)"
PROJECT_DIR="$(cd "$SCRIPT_DIR/../.." && pwd)"

if [[ -f "$PROJECT_DIR/.env" && "${SAANMI_BACKUP_MODE:-compose}" == "compose" ]]; then
  set -a; source "$PROJECT_DIR/.env"; set +a
fi

MODE="${SAANMI_BACKUP_MODE:-compose}"
BACKUP_DIR="${BACKUP_DIR:-/srv/saanmi/backups}"
RETENTION_DAYS="${BACKUP_RETENTION_DAYS:-14}"
STAMP="$(date +%Y%m%d-%H%M%S)"
TARGET="$BACKUP_DIR/saanmi-$STAMP"

log() { echo "[$(date '+%F %T')] $*"; }

if ! [[ "$RETENTION_DAYS" =~ ^[0-9]+$ ]] || (( RETENTION_DAYS < 1 )); then
  echo "BACKUP_RETENTION_DAYS muss eine Zahl >= 1 sein" >&2; exit 1
fi

mkdir -p "$TARGET.partial"
trap 'rm -rf "$TARGET.partial"' ERR

log "Sichere Datenbank …"
case "$MODE" in
  compose)
    docker compose --project-directory "$PROJECT_DIR" exec -T db \
      sh -c 'pg_dump -U "$POSTGRES_USER" -d "$POSTGRES_DB" --format=custom --compress=6' \
      > "$TARGET.partial/db.dump"
    ;;
  local)
    : "${BACKUP_DATABASE_URL:?BACKUP_DATABASE_URL fehlt (Modus local)}"
    pg_dump --dbname="$BACKUP_DATABASE_URL" --format=custom --compress=6 \
      > "$TARGET.partial/db.dump"
    ;;
  *) echo "Unbekannter Modus: $MODE" >&2; exit 1 ;;
esac
[[ -s "$TARGET.partial/db.dump" ]] || { echo "Datenbank-Dump ist leer" >&2; exit 1; }

log "Sichere hochgeladene Dateien …"
case "$MODE" in
  compose)
    docker compose --project-directory "$PROJECT_DIR" exec -T api \
      tar -C /data -czf - uploads > "$TARGET.partial/uploads.tar.gz"
    ;;
  local)
    : "${BACKUP_UPLOAD_DIR:?BACKUP_UPLOAD_DIR fehlt (Modus local)}"
    tar -C "$(dirname "$BACKUP_UPLOAD_DIR")" -czf "$TARGET.partial/uploads.tar.gz" \
      "$(basename "$BACKUP_UPLOAD_DIR")"
    ;;
esac

( cd "$TARGET.partial" && sha256sum db.dump uploads.tar.gz > SHA256SUMS )
mv "$TARGET.partial" "$TARGET"
trap - ERR
log "Backup fertig: $TARGET ($(du -sh "$TARGET" | cut -f1))"

log "Entferne Backups älter als $RETENTION_DAYS Tage …"
find "$BACKUP_DIR" -maxdepth 1 -type d -name 'saanmi-*' -mtime "+$((RETENTION_DAYS - 1))" \
  ! -path "$TARGET" -print -exec rm -rf {} +
# Abgebrochene Teil-Backups aufräumen
find "$BACKUP_DIR" -maxdepth 1 -type d -name 'saanmi-*.partial' -mmin +60 -exec rm -rf {} +
log "Fertig."
