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
-- Chat (0.13.0): Nachrichten verschwinden nach 72 h und gehören nicht ins Backup
CREATE TABLE messages (id serial PRIMARY KEY, body text NOT NULL);
INSERT INTO messages (body) VALUES ('Geheime Nachricht 🤫');
CREATE TABLE notifications (id serial PRIMARY KEY, body text);
INSERT INTO notifications (body) VALUES ('Vorschau: Geheime Nachricht');
SQL
mkdir -p "$WORK/data/uploads/profile"
echo "Familienfoto" > "$WORK/data/uploads/profile/mia.jpg"
head -c 200000 /dev/urandom > "$WORK/data/uploads/dokument.pdf"
# Android-App liegt auch im Upload-Verzeichnis, gehört aber nicht ins Backup
mkdir -p "$WORK/data/uploads/app-releases"
echo "apk" > "$WORK/data/uploads/app-releases/SaAnMi-APP-1100-test.apk"
BEFORE_DB="$(psql -tA "$APP_URL" -c "SELECT string_agg(name || ':' || ST_AsText(center) || ':' || radius_m, ';' ORDER BY name) FROM family_places_demo")"
BEFORE_FILES="$(cd "$WORK/data" && find uploads -path uploads/app-releases -prune -o -type f -exec sha256sum {} + | sort)"

echo "== Backup"
SAANMI_BACKUP_MODE=local BACKUP_DIR="$WORK/backups" BACKUP_RETENTION_DAYS=14 \
  BACKUP_DATABASE_URL="$APP_URL" BACKUP_UPLOAD_DIR="$WORK/data/uploads" \
  "$SCRIPT_DIR/backup.sh"
BK="$(find "$WORK/backups" -maxdepth 1 -type d -name 'saanmi-*' | head -1)"
[[ -n "$BK" ]] || fail "kein Backup erzeugt"
[[ "$(stat -c %a "$BK/db.dump")" == "600" ]] || fail "Backup-Datei ist nicht auf 600 beschränkt"
CONTENT="$(tar -tzf "$BK/uploads.tar.gz")"
grep -q "app-releases" <<<"$CONTENT" && fail "Android-App ist im Backup gelandet"
grep -q "uploads/dokument.pdf" <<<"$CONTENT" || fail "Dokument fehlt im Backup"

echo "== Daten zerstören"
psql -q "$APP_URL" -c "DROP TABLE family_places_demo; DROP TABLE messages; DROP TABLE notifications"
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
[[ "$(psql -tA "$APP_URL" -c "SELECT count(*) FROM messages")" == "0" ]] \
  || fail "Chat-Nachrichten sind im Backup gelandet"
[[ "$(psql -tA "$APP_URL" -c "SELECT count(*) FROM notifications")" == "0" ]] \
  || fail "Benachrichtigungen (mit Textvorschau) sind im Backup gelandet"
echo "Datenbank: $AFTER_DB"
echo "Dateien:   $(echo "$AFTER_FILES" | wc -l) identisch"

echo "== Verschlüsseltes Backup (age)"
if command -v age >/dev/null && command -v age-keygen >/dev/null; then
  age-keygen -o "$WORK/key.txt" 2>/dev/null
  PUB="$(age-keygen -y "$WORK/key.txt")"
  SAANMI_BACKUP_MODE=local BACKUP_DIR="$WORK/enc" BACKUP_RETENTION_DAYS=14 BACKUP_AGE_RECIPIENT="$PUB" \
    BACKUP_DATABASE_URL="$APP_URL" BACKUP_UPLOAD_DIR="$WORK/data/uploads" \
    "$SCRIPT_DIR/backup.sh"
  EBK="$(find "$WORK/enc" -maxdepth 1 -type d -name 'saanmi-*' | head -1)"
  [[ -f "$EBK/db.dump.age" && -f "$EBK/uploads.tar.gz.age" ]] || fail "verschlüsselte Dateien fehlen"
  [[ ! -e "$EBK/db.dump" && ! -e "$EBK/uploads.tar.gz" ]] || fail "unverschlüsselte Dateien im Backup"
  grep -q "Familienfoto" < <(cat "$EBK"/*) && fail "Klartext im verschlüsselten Backup gefunden"
  head -c 21 "$EBK/db.dump.age" | grep -q "age-encryption.org" || fail "keine age-Datei"
  # Ohne Schlüssel: Abbruch
  if SAANMI_RESTORE_YES=1 SAANMI_BACKUP_MODE=local "$SCRIPT_DIR/restore.sh" "$EBK" 2>/dev/null; then
    fail "verschlüsseltes Backup ohne Schlüssel wiederhergestellt"
  fi
  # Falscher Schlüssel: Abbruch
  age-keygen -o "$WORK/wrong.txt" 2>/dev/null
  if SAANMI_RESTORE_YES=1 SAANMI_BACKUP_MODE=local BACKUP_AGE_IDENTITY="$WORK/wrong.txt" \
    RESTORE_ADMIN_URL="$ADMIN_URL" RESTORE_DATABASE_URL="$APP_URL" RESTORE_DB_NAME="$DB" \
    RESTORE_APP_USER="$APP" RESTORE_UPLOAD_PARENT="$WORK/data" "$SCRIPT_DIR/restore.sh" "$EBK" 2>/dev/null; then
    fail "falscher Schlüssel wurde akzeptiert"
  fi
  psql -q "$APP_URL" -c "DROP TABLE family_places_demo"
  rm -rf "$WORK/data/uploads"
  SAANMI_RESTORE_YES=1 SAANMI_BACKUP_MODE=local BACKUP_AGE_IDENTITY="$WORK/key.txt" \
    RESTORE_ADMIN_URL="$ADMIN_URL" RESTORE_DATABASE_URL="$APP_URL" \
    RESTORE_DB_NAME="$DB" RESTORE_APP_USER="$APP" RESTORE_UPLOAD_PARENT="$WORK/data" \
    "$SCRIPT_DIR/restore.sh" "$EBK"
  ENC_DB="$(psql -tA "$APP_URL" -c "SELECT string_agg(name || ':' || ST_AsText(center) || ':' || radius_m, ';' ORDER BY name) FROM family_places_demo")"
  ENC_FILES="$(cd "$WORK/data" && find uploads -type f -exec sha256sum {} + | sort)"
  [[ "$BEFORE_DB" == "$ENC_DB" ]] || fail "Datenbankinhalt nach verschlüsseltem Restore weicht ab"
  [[ "$BEFORE_FILES" == "$ENC_FILES" ]] || fail "Dateien nach verschlüsseltem Restore weichen ab"
  echo "Verschlüsselt: identisch wiederhergestellt; ohne/mit falschem Schlüssel abgelehnt"
  echo "== Probelauf (verify-backup.sh)"
  BACKUP_AGE_IDENTITY="$WORK/key.txt" BACKUP_DIR="$WORK/enc" "$SCRIPT_DIR/verify-backup.sh" | tail -1 | grep -q "wiederherstellbar" \
    || fail "Probelauf meldet ein gutes Backup als fehlerhaft"
  if BACKUP_AGE_IDENTITY="$WORK/wrong.txt" "$SCRIPT_DIR/verify-backup.sh" "$EBK" >/dev/null 2>&1; then
    fail "Probelauf akzeptiert falschen Schlüssel"
  fi
  "$SCRIPT_DIR/verify-backup.sh" "$BK" | tail -1 | grep -q "wiederherstellbar" || fail "Probelauf (unverschlüsselt) fehlgeschlagen"
  echo "Probelauf: erkennt gute Backups und falsche Schlüssel"
else
  echo "age nicht installiert – Verschlüsselungstest übersprungen" >&2
  [[ "${REQUIRE_AGE:-0}" == "1" ]] && fail "age wird verlangt (REQUIRE_AGE=1)"
fi
echo "ERGEBNIS: Backup und Wiederherstellung erfolgreich."
