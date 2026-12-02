#!/usr/bin/env bash
# =====================================================================
# Automatischer Wiederherstellungstest (lokaler Modus).
# Benötigt einen PostgreSQL-Server mit PostGIS und eine Admin-Verbindung.
#
#   TEST_PG_ADMIN_URL=postgresql://postgres:PASS@127.0.0.1:5432/postgres \
#     ./infrastructure/scripts/test-backup-restore.sh
#
# Ablauf: Testdatenbank anlegen -> Daten + Dateien erzeugen -> Backup ->
# Daten zerstören -> Restore -> prüfen, dass alles exakt wieder da ist.
# =====================================================================
set -euo pipefail
SCRIPT_DIR="$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd)"
ADMIN_URL="${TEST_PG_ADMIN_URL:?TEST_PG_ADMIN_URL fehlt}"
DB=saanmi_restore_test
APP=saanmi_restore_app
APP_PW="restore_$(date +%s)"
WORK="$(mktemp -d)"
HOSTPART="${ADMIN_URL#*@}"; HOSTPART="${HOSTPART%%/*}"
APP_URL="postgresql://$APP:$APP_PW@$HOSTPART/$DB"

cleanup() {
  psql -q "$ADMIN_URL" -c "DROP DATABASE IF EXISTS $DB WITH (FORCE)" -c "DROP ROLE IF EXISTS $APP" >/dev/null 2>&1 || true
  rm -rf "$WORK"
}
trap cleanup EXIT
fail() { echo "FEHLGESCHLAGEN: $*" >&2; exit 1; }

echo "== Vorbereitung"
cleanup; WORK="$(mktemp -d)"
psql -q -v ON_ERROR_STOP=1 "$ADMIN_URL" \
  -c "CREATE ROLE $APP LOGIN NOSUPERUSER PASSWORD '$APP_PW'" \
  -c "CREATE DATABASE $DB OWNER $APP"
psql -q -v ON_ERROR_STOP=1 "${ADMIN_URL%/*}/$DB" -c "CREATE EXTENSION postgis; CREATE EXTENSION pgcrypto; CREATE EXTENSION citext;"
psql -q -v ON_ERROR_STOP=1 "$APP_URL" <<'SQL'
CREATE TABLE family_places_demo (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  name citext NOT NULL,
  center geography(Point, 4326) NOT NULL,
  radius_m int NOT NULL
);
INSERT INTO family_places_demo (name, center, radius_m) VALUES
  ('Zuhause', ST_SetSRID(ST_MakePoint(13.4050, 52.5200), 4326), 150),
  ('Arbeitsstelle Andreas', ST_SetSRID(ST_MakePoint(13.3777, 52.5163), 4326), 200);
SQL
mkdir -p "$WORK/data/uploads/profile"
echo "Familienfoto" > "$WORK/data/uploads/profile/mia.jpg"
head -c 200000 /dev/urandom > "$WORK/data/uploads/dokument.pdf"
BEFORE_DB="$(psql -tA "$APP_URL" -c "SELECT string_agg(name || ':' || ST_AsText(center) || ':' || radius_m, ';' ORDER BY name) FROM family_places_demo")"
BEFORE_FILES="$(cd "$WORK/data" && find uploads -type f -exec sha256sum {} + | sort)"

echo "== Backup"
SAANMI_BACKUP_MODE=local BACKUP_DIR="$WORK/backups" BACKUP_RETENTION_DAYS=14 \
  BACKUP_DATABASE_URL="$APP_URL" BACKUP_UPLOAD_DIR="$WORK/data/uploads" \
  "$SCRIPT_DIR/backup.sh"
BK="$(find "$WORK/backups" -maxdepth 1 -type d -name 'saanmi-*' | head -1)"
[[ -n "$BK" ]] || fail "kein Backup erzeugt"
[[ "$(stat -c %a "$BK/db.dump")" == "600" ]] || fail "Backup-Datei ist nicht auf 600 beschränkt"

echo "== Daten zerstören"
psql -q "$APP_URL" -c "DROP TABLE family_places_demo"
rm -rf "$WORK/data/uploads"; mkdir -p "$WORK/data/uploads"; echo "fremd" > "$WORK/data/uploads/neu.txt"

echo "== Beschädigtes Backup muss abgelehnt werden"
cp -r "$BK" "$WORK/kaputt"; echo x >> "$WORK/kaputt/db.dump"
if SAANMI_RESTORE_YES=1 SAANMI_BACKUP_MODE=local "$SCRIPT_DIR/restore.sh" "$WORK/kaputt" 2>/dev/null; then
  fail "beschädigtes Backup wurde nicht erkannt"
fi

echo "== Wiederherstellung"
SAANMI_RESTORE_YES=1 SAANMI_BACKUP_MODE=local \
  RESTORE_ADMIN_URL="$ADMIN_URL" RESTORE_DATABASE_URL="$APP_URL" \
  RESTORE_DB_NAME="$DB" RESTORE_APP_USER="$APP" RESTORE_UPLOAD_PARENT="$WORK/data" \
  "$SCRIPT_DIR/restore.sh" "$BK"

echo "== Prüfung"
AFTER_DB="$(psql -tA "$APP_URL" -c "SELECT string_agg(name || ':' || ST_AsText(center) || ':' || radius_m, ';' ORDER BY name) FROM family_places_demo")"
AFTER_FILES="$(cd "$WORK/data" && find uploads -type f -exec sha256sum {} + | sort)"
OWNER="$(psql -tA "$APP_URL" -c "SELECT tableowner FROM pg_tables WHERE tablename='family_places_demo'")"
[[ "$BEFORE_DB" == "$AFTER_DB" ]] || fail "Datenbankinhalt weicht ab"
[[ "$BEFORE_FILES" == "$AFTER_FILES" ]] || fail "Dateien weichen ab"
[[ "$OWNER" == "$APP" ]] || fail "Tabelle gehört '$OWNER' statt der Anwendungsrolle"
echo "Datenbank: $AFTER_DB"
echo "Dateien:   $(echo "$AFTER_FILES" | wc -l) identisch"
echo "ERGEBNIS: Backup und Wiederherstellung erfolgreich."
