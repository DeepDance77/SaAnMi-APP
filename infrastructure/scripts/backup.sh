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
# Verschlüsselung (empfohlen, ab 0.10.0): Ist BACKUP_AGE_RECIPIENT gesetzt (öffentlicher
# age-Schlüssel „age1…“), entstehen stattdessen db.dump.age und uploads.tar.gz.age.
# Die Daten werden direkt beim Schreiben verschlüsselt – unverschlüsselt liegen sie nie
# auf der Platte. Der GEHEIME Schlüssel gehört NICHT auf den Server (Passwortmanager),
# er wird nur zur Wiederherstellung gebraucht.
#
# Aufruf auf dem Server (im Projektverzeichnis):
#   ./infrastructure/scripts/backup.sh
#
# Modi (SAANMI_BACKUP_MODE):
#   compose (Standard) – nutzt "docker compose exec" auf dem Server
#   local              – nutzt lokale pg_dump/Verzeichnisse (Tests/Entwicklung)
#
# Die Android-App (uploads/app-releases) wird nicht gesichert: sie lässt sich jederzeit neu
# bauen bzw. hochladen und würde jedes Backup um rund 45 MB vergrößern.
# Geheimnisse werden NICHT gesichert (.env bleibt außen vor) – siehe docs/BACKUP.md.
# =====================================================================
set -euo pipefail
umask 077   # Backups nur für den Eigentümer lesbar

SCRIPT_DIR="$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd)"
PROJECT_DIR="$(cd "$SCRIPT_DIR/../.." && pwd)"

if [[ -f "$PROJECT_DIR/.env" && "${SAANMI_BACKUP_MODE:-compose}" == "compose" ]]; then
  set -a
  # shellcheck disable=SC1091
  source "$PROJECT_DIR/.env"
  set +a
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

RECIPIENT="${BACKUP_AGE_RECIPIENT:-}"
EXT=""
if [[ -n "$RECIPIENT" ]]; then
  [[ "$RECIPIENT" == age1* ]] || { echo "BACKUP_AGE_RECIPIENT muss ein öffentlicher age-Schlüssel (age1…) sein" >&2; exit 1; }
  command -v age >/dev/null || { echo "Programm 'age' fehlt (sudo apt install age)" >&2; exit 1; }
  EXT=".age"
fi
# Schreibt stdin in die Zieldatei – verschlüsselt, wenn ein Empfängerschlüssel gesetzt ist
sink() {
  if [[ -n "$RECIPIENT" ]]; then age -r "$RECIPIENT" -o "$1$EXT"; else cat > "$1"; fi
}

mkdir -p "$TARGET.partial"
trap 'rm -rf "$TARGET.partial"' ERR

# Chat-Nachrichten verschwinden nach 72 Stunden (auch auf dem Server) – darum landen sie
# nicht im Backup, genauso wenig wie Benachrichtigungen (enthalten Textvorschauen).
# Die Tabellen selbst (Struktur) sind enthalten, nur ohne Inhalt.
NO_DATA="--exclude-table-data=messages --exclude-table-data=message_attachments --exclude-table-data=notifications --exclude-table-data=notification_deliveries"

log "Sichere Datenbank …"
case "$MODE" in
  compose)
    docker compose --project-directory "$PROJECT_DIR" exec -T db \
      sh -c "pg_dump -U \"\$POSTGRES_USER\" -d \"\$POSTGRES_DB\" --format=custom --compress=6 $NO_DATA" \
      | sink "$TARGET.partial/db.dump"
    ;;
  local)
    : "${BACKUP_DATABASE_URL:?BACKUP_DATABASE_URL fehlt (Modus local)}"
    # shellcheck disable=SC2086  # NO_DATA sind bewusst mehrere Argumente
    pg_dump --dbname="$BACKUP_DATABASE_URL" --format=custom --compress=6 $NO_DATA \
      | sink "$TARGET.partial/db.dump"
    ;;
  *) echo "Unbekannter Modus: $MODE" >&2; exit 1 ;;
esac
[[ -s "$TARGET.partial/db.dump$EXT" ]] || { echo "Datenbank-Dump ist leer" >&2; exit 1; }

log "Sichere hochgeladene Dateien …"
case "$MODE" in
  compose)
    docker compose --project-directory "$PROJECT_DIR" exec -T api \
      tar -C /data --exclude=uploads/app-releases --exclude=uploads/messages -czf - uploads | sink "$TARGET.partial/uploads.tar.gz"
    ;;
  local)
    : "${BACKUP_UPLOAD_DIR:?BACKUP_UPLOAD_DIR fehlt (Modus local)}"
    tar -C "$(dirname "$BACKUP_UPLOAD_DIR")" --exclude="$(basename "$BACKUP_UPLOAD_DIR")/app-releases" \
      --exclude="$(basename "$BACKUP_UPLOAD_DIR")/messages" \
      -czf - "$(basename "$BACKUP_UPLOAD_DIR")" \
      | sink "$TARGET.partial/uploads.tar.gz"
    ;;
esac

( cd "$TARGET.partial" && sha256sum "db.dump$EXT" "uploads.tar.gz$EXT" > SHA256SUMS )
[[ -n "$RECIPIENT" ]] && log "Verschlüsselt für ${RECIPIENT:0:12}…"

mv "$TARGET.partial" "$TARGET"
trap - ERR
log "Backup fertig: $TARGET ($(du -sh "$TARGET" | cut -f1))"

log "Entferne Backups älter als $RETENTION_DAYS Tage …"
find "$BACKUP_DIR" -maxdepth 1 -type d -name 'saanmi-*' -mtime "+$((RETENTION_DAYS - 1))" \
  ! -path "$TARGET" -print -exec rm -rf {} +
# Abgebrochene Teil-Backups aufräumen
find "$BACKUP_DIR" -maxdepth 1 -type d -name 'saanmi-*.partial' -mmin +60 -exec rm -rf {} +
log "Fertig."
