#!/usr/bin/env bash
# =====================================================================
# SaAnMi APP – Signaturschlüssel für die Android-APK erzeugen (einmalig)
#
#   ./infrastructure/scripts/android-keystore.sh [Zielverzeichnis]
#
# Erzeugt ohne Java nur mit openssl einen PKCS12-Schlüsselspeicher (RSA 4096, 30 Jahre gültig)
# mit zufälligem Passwort und zeigt die vier Werte für die GitHub-Secrets an:
#   SAANMI_KEYSTORE_BASE64, SAANMI_KEYSTORE_PASSWORD, SAANMI_KEY_ALIAS, SAANMI_KEY_PASSWORD
#
# WICHTIG: Den Schlüssel (Datei + Passwort) sicher aufbewahren (Passwortmanager).
# Geht er verloren, lassen sich Updates nicht mehr über die installierte App spielen –
# alle müssten die App neu installieren. Er gehört NIE ins Repository.
#
# Für automatische Tests: SAANMI_KEYSTORE_QUIET=1 schreibt nur die Variablen (KEY=WERT).
# =====================================================================
set -euo pipefail
DIR="${1:-.}"
FILE="$DIR/saanmi-android.keystore"
ALIAS="saanmi"
[[ -e "$FILE" ]] && { echo "$FILE gibt es schon – wird nicht überschrieben." >&2; exit 1; }
command -v openssl >/dev/null || { echo "openssl fehlt" >&2; exit 1; }

umask 077
TMP="$(mktemp -d)"
trap 'rm -rf "$TMP"' EXIT
PASS="$(openssl rand -hex 24)"
openssl req -x509 -newkey rsa:4096 -sha256 -days 10950 -nodes \
  -subj "/CN=SaAnMi APP/O=Familie" \
  -keyout "$TMP/key.pem" -out "$TMP/cert.pem" 2>/dev/null
# PKCS12 mit klassischen Algorithmen, die jede Java-/Android-Version lesen kann
openssl pkcs12 -export -name "$ALIAS" -inkey "$TMP/key.pem" -in "$TMP/cert.pem" \
  -out "$FILE" -passout "pass:$PASS" \
  -keypbe PBE-SHA1-3DES -certpbe PBE-SHA1-3DES -macalg sha1 2>/dev/null
FPR="$(openssl x509 -in "$TMP/cert.pem" -noout -fingerprint -sha256 | cut -d= -f2)"

if [[ "${SAANMI_KEYSTORE_QUIET:-0}" == "1" ]]; then
  echo "SAANMI_KEYSTORE_FILE=$(cd "$DIR" && pwd)/saanmi-android.keystore"
  echo "SAANMI_KEYSTORE_PASSWORD=$PASS"
  echo "SAANMI_KEY_ALIAS=$ALIAS"
  echo "SAANMI_KEY_PASSWORD=$PASS"
  exit 0
fi

cat <<EOF
✔ $FILE erzeugt (Fingerabdruck SHA-256: $FPR)

In GitHub eintragen: Repository → Settings → Secrets and variables → Actions → New repository secret

  SAANMI_KEYSTORE_PASSWORD  = $PASS
  SAANMI_KEY_PASSWORD       = $PASS
  SAANMI_KEY_ALIAS          = $ALIAS
  SAANMI_KEYSTORE_BASE64    = (Inhalt der Datei $FILE.base64 – wird gleich erzeugt)

Danach:
  1. Datei $FILE UND das Passwort im Passwortmanager sichern.
  2. $FILE.base64 nach dem Eintragen löschen:  rm $FILE.base64
EOF
base64 -w0 "$FILE" > "$FILE.base64"
