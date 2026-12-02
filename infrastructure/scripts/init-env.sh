#!/usr/bin/env bash
# =====================================================================
# SaAnMi APP – .env für den Server mit sicheren Zufallswerten anlegen
#
#   ./infrastructure/scripts/init-env.sh --domain familie-muster.duckdns.org --email du@example.de
#        [--ntfy]          Überwachung per Push aufs Handy (zufälliges ntfy-Thema)
#        [--no-backup-key] Backups NICHT verschlüsseln (nicht empfohlen)
#        [--output DATEI]  Standard: .env im Projektverzeichnis
#
# - überschreibt NIE eine vorhandene .env
# - Passwörter/Schlüssel: openssl rand -hex 32 (nur Buchstaben und Ziffern)
# - Backup-Schlüssel (age): der öffentliche Teil kommt in die .env, der GEHEIME Teil wird
#   genau einmal angezeigt und nirgends gespeichert -> in den Passwortmanager!
# =====================================================================
set -euo pipefail
SCRIPT_DIR="$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd)"
PROJECT_DIR="$(cd "$SCRIPT_DIR/../.." && pwd)"
OUT="$PROJECT_DIR/.env"
DOMAIN="" EMAIL="" NTFY=0 BACKUP_KEY=1

while (( $# )); do
  case "$1" in
    --domain) DOMAIN="${2:-}"; shift 2 ;;
    --email) EMAIL="${2:-}"; shift 2 ;;
    --ntfy) NTFY=1; shift ;;
    --no-backup-key) BACKUP_KEY=0; shift ;;
    --output) OUT="${2:-}"; shift 2 ;;
    *) echo "Unbekannte Angabe: $1" >&2; exit 2 ;;
  esac
done

[[ "$DOMAIN" =~ ^[a-z0-9]([a-z0-9-]*[a-z0-9])?(\.[a-z0-9]([a-z0-9-]*[a-z0-9])?)+$ ]] \
  || { echo "Bitte --domain angeben, z. B. familie-muster.duckdns.org" >&2; exit 2; }
[[ "$EMAIL" =~ ^[^@[:space:]]+@[^@[:space:]]+\.[^@[:space:]]+$ ]] \
  || { echo "Bitte --email angeben (für Zertifikatswarnungen von Let's Encrypt)" >&2; exit 2; }
[[ -e "$OUT" ]] && { echo "$OUT gibt es schon – wird nicht überschrieben." >&2; exit 1; }
command -v openssl >/dev/null || { echo "openssl fehlt" >&2; exit 1; }

rnd() { openssl rand -hex 32; }
PUB="" SECRET_KEY_LINE=""
if (( BACKUP_KEY )); then
  command -v age-keygen >/dev/null || { echo "age fehlt (sudo apt install age) – oder --no-backup-key" >&2; exit 1; }
  # Schlüsselpaar nur im Speicher erzeugen
  pair="$(age-keygen 2>/dev/null)"
  PUB="$(grep -o 'age1[0-9a-z]*' <<<"$pair" | head -1)"
  SECRET_KEY_LINE="$(grep '^AGE-SECRET-KEY-' <<<"$pair")"
  unset pair
fi
NTFY_URL=""
(( NTFY )) && NTFY_URL="https://ntfy.sh/saanmi-$(openssl rand -hex 12)"

umask 077
sed \
  -e "s|^SAANMI_DOMAIN=.*|SAANMI_DOMAIN=$DOMAIN|" \
  -e "s|^ACME_EMAIL=.*|ACME_EMAIL=$EMAIL|" \
  -e "s|^POSTGRES_ADMIN_PASSWORD=.*|POSTGRES_ADMIN_PASSWORD=$(rnd)|" \
  -e "s|^SECRET_KEY=.*|SECRET_KEY=$(rnd)|" \
  -e "s|^CORS_ORIGINS=.*|CORS_ORIGINS=https://$DOMAIN|" \
  -e "s|^EXPO_PUBLIC_API_URL=.*|EXPO_PUBLIC_API_URL=https://$DOMAIN/api|" \
  -e "s|^BACKUP_AGE_RECIPIENT=.*|BACKUP_AGE_RECIPIENT=$PUB|" \
  -e "s|^NTFY_URL=.*|NTFY_URL=$NTFY_URL|" \
  "$PROJECT_DIR/.env.example" > "$OUT.tmp"
# Anwendungspasswort an beiden Stellen gleich (POSTGRES_PASSWORD und lokale DATABASE_URL)
DBPW="$(rnd)"
sed -i -e "s|^POSTGRES_PASSWORD=.*|POSTGRES_PASSWORD=$DBPW|" \
  -e "s|CHANGE_ME_STRONG_DB_PASSWORD|$DBPW|g" "$OUT.tmp"
chmod 600 "$OUT.tmp"
mv "$OUT.tmp" "$OUT"
echo "✔ $OUT angelegt (nur für dich lesbar)."
[[ -n "$NTFY_URL" ]] && echo "✔ Störungsmeldungen: App 'ntfy' installieren und dieses Thema abonnieren: ${NTFY_URL#https://ntfy.sh/}"

if [[ -n "$SECRET_KEY_LINE" ]]; then
  cat <<EOF

================== GEHEIMER BACKUP-SCHLÜSSEL – JETZT SICHERN ==================
$SECRET_KEY_LINE
===============================================================================
Diesen Schlüssel JETZT in deinem Passwortmanager speichern. Er wird nur einmal
angezeigt und nirgends gespeichert. Ohne ihn lassen sich die verschlüsselten
Backups NICHT wiederherstellen. Er gehört nicht auf den Server.
EOF
fi
