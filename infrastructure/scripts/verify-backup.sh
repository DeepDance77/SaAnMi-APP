#!/usr/bin/env bash
# =====================================================================
# SaAnMi APP – Backup prüfen, OHNE etwas wiederherzustellen (Probelauf)
#
#   BACKUP_AGE_IDENTITY=~/saanmi-backup-key.txt ./infrastructure/scripts/verify-backup.sh [Backup-Verzeichnis]
#
# Ohne Verzeichnis wird das neueste Backup in BACKUP_DIR geprüft. Kontrolliert:
#   1. Prüfsummen
#   2. Entschlüsselung (bei *.age) – also: passt der geheime Schlüssel noch?
#   3. Datenbank-Dump lesbar (Inhaltsverzeichnis, Anzahl Tabellen mit Daten)
#   4. Datei-Archiv lesbar (Anzahl Dateien)
# Entschlüsselte Zwischendateien liegen nur kurz in einem privaten Temp-Verzeichnis.
# Empfehlung: vierteljährlich ausführen (auch auf einem eigenen Rechner möglich).
# =====================================================================
set -euo pipefail
SCRIPT_DIR="$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd)"
PROJECT_DIR="$(cd "$SCRIPT_DIR/../.." && pwd)"
if [[ -f "$PROJECT_DIR/.env" && -z "${BACKUP_DIR:-}" ]]; then
  BACKUP_DIR="$(grep -E '^BACKUP_DIR=' "$PROJECT_DIR/.env" | cut -d= -f2-)"
fi
BACKUP_DIR="${BACKUP_DIR:-/srv/saanmi/backups}"

SRC="${1:-}"
if [[ -z "$SRC" ]]; then
  SRC="$(find "$BACKUP_DIR" -maxdepth 1 -type d -name 'saanmi-*' ! -name '*.partial' -printf '%T@ %p\n' 2>/dev/null \
    | sort -n | tail -1 | cut -d' ' -f2-)"
  [[ -n "$SRC" ]] || { echo "Kein Backup in $BACKUP_DIR gefunden." >&2; exit 1; }
fi
SRC="$(cd "$SRC" && pwd)"
echo "Prüfe $SRC"

( cd "$SRC" && sha256sum --check --quiet SHA256SUMS ) || { echo "✘ Prüfsummen stimmen nicht" >&2; exit 1; }
echo "✔ Prüfsummen"

TMP="$(umask 077 && mktemp -d)"
trap 'rm -rf "$TMP"' EXIT
DUMP="$SRC/db.dump" FILES="$SRC/uploads.tar.gz"
if [[ -f "$SRC/db.dump.age" ]]; then
  : "${BACKUP_AGE_IDENTITY:?Backup ist verschlüsselt – BACKUP_AGE_IDENTITY (Datei mit dem geheimen Schlüssel) angeben}"
  age -d -i "$BACKUP_AGE_IDENTITY" -o "$TMP/db.dump" "$SRC/db.dump.age" \
    || { echo "✘ Entschlüsselung fehlgeschlagen – falscher Schlüssel?" >&2; exit 1; }
  age -d -i "$BACKUP_AGE_IDENTITY" -o "$TMP/uploads.tar.gz" "$SRC/uploads.tar.gz.age"
  DUMP="$TMP/db.dump" FILES="$TMP/uploads.tar.gz"
  echo "✔ Entschlüsselung mit deinem Schlüssel"
fi

if command -v pg_restore >/dev/null; then
  toc="$(pg_restore -l "$DUMP")"
elif [[ -f "$PROJECT_DIR/docker-compose.yml" ]] && command -v docker >/dev/null; then
  toc="$(docker compose --project-directory "$PROJECT_DIR" exec -T db pg_restore -l < "$DUMP")"
else
  echo "✘ pg_restore nicht verfügbar (PostgreSQL-Client oder Docker nötig)" >&2; exit 1
fi
tables="$(grep -c ' TABLE DATA ' <<<"$toc" || true)"
(( tables > 0 )) || { echo "✘ Datenbank-Dump enthält keine Tabellendaten" >&2; exit 1; }
echo "✔ Datenbank-Dump lesbar ($tables Tabellen mit Daten)"

files="$(tar -tzf "$FILES" | grep -vc '/$' || true)"
echo "✔ Datei-Archiv lesbar ($files Dateien)"
echo "ERGEBNIS: Backup ist vollständig und wiederherstellbar."
