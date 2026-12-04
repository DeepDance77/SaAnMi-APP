#!/usr/bin/env bash
# =====================================================================
# SaAnMi APP – Konfiguration vor dem Produktivstart prüfen
#
#   ./infrastructure/scripts/check-production.sh [.env]
#
# Bricht mit Exit-Code 1 ab, wenn etwas unsicher ist (✘). Hinweise (⚠) sind Empfehlungen.
# Zeigt NIE Passwörter oder Schlüssel an.
# =====================================================================
set -uo pipefail

ENV_FILE="${1:-.env}"
errors=0
bad() { echo "✘ $*"; errors=$((errors + 1)); }
good() { echo "✔ $*"; }
warn() { echo "⚠ $*"; }

[[ -f "$ENV_FILE" ]] || { echo "✘ $ENV_FILE nicht gefunden (cp .env.example .env)"; exit 1; }

# Werte lesen, ohne die Datei auszuführen
val() { grep -E "^$1=" "$ENV_FILE" | tail -1 | cut -d= -f2- | sed -e 's/^"//' -e 's/"$//' -e "s/^'//" -e "s/'$//"; }

perm="$(stat -c %a "$ENV_FILE")"
if [[ "$perm" == "600" || "$perm" == "400" ]]; then good ".env nur für den Eigentümer lesbar ($perm)"; else bad ".env hat Rechte $perm – bitte: chmod 600 $ENV_FILE"; fi

if grep -q "CHANGE_ME" "$ENV_FILE"; then bad "Es stehen noch Platzhalter (CHANGE_ME) in der .env"; else good "Keine Platzhalter mehr"; fi

if [[ "$(val SAANMI_ENV)" == "production" ]]; then good "SAANMI_ENV=production"; else bad "SAANMI_ENV muss production sein"; fi

domain="$(val SAANMI_DOMAIN)"
if [[ -z "$domain" || "$domain" == "example.duckdns.org" || "$domain" == localhost* ]]; then
  bad "SAANMI_DOMAIN ist nicht gesetzt (z. B. familie-muster.duckdns.org)"
elif [[ ! "$domain" =~ ^[a-z0-9]([a-z0-9-]*[a-z0-9])?(\.[a-z0-9]([a-z0-9-]*[a-z0-9])?)+$ ]]; then
  bad "SAANMI_DOMAIN '$domain' ist kein gültiger Domainname"
else
  good "Domain: $domain"
fi

email="$(val ACME_EMAIL)"
if [[ -z "$email" || "$email" == *example.com ]]; then bad "ACME_EMAIL fehlt (für Zertifikatswarnungen von Let's Encrypt)"; else good "ACME_EMAIL gesetzt"; fi

secret="$(val SECRET_KEY)"
if (( ${#secret} >= 32 )); then good "SECRET_KEY lang genug (${#secret} Zeichen)"; else bad "SECRET_KEY zu kurz (mindestens 32 Zeichen: openssl rand -hex 32)"; fi

for k in POSTGRES_ADMIN_PASSWORD POSTGRES_PASSWORD; do
  v="$(val "$k")"
  if (( ${#v} < 16 )); then
    bad "$k zu kurz (mindestens 16 Zeichen)"
  elif [[ ! "$v" =~ ^[A-Za-z0-9]+$ ]]; then
    warn "$k enthält Sonderzeichen – bitte nur Buchstaben und Ziffern verwenden (openssl rand -hex 32)"
  else
    good "$k sicher"
  fi
done
if [[ -n "$(val POSTGRES_PASSWORD)" && "$(val POSTGRES_PASSWORD)" == "$(val POSTGRES_ADMIN_PASSWORD)" ]]; then
  bad "Datenbank-Administrator und Anwendung haben dasselbe Passwort"
fi
[[ "$(val POSTGRES_USER)" != "$(val POSTGRES_ADMIN_USER)" ]] || bad "POSTGRES_USER und POSTGRES_ADMIN_USER müssen verschieden sein"

cors="$(val CORS_ORIGINS)"
if [[ -n "$domain" && ",$cors," == *",https://$domain,"* ]]; then good "CORS erlaubt nur https://$domain"
else bad "CORS_ORIGINS sollte https://$domain enthalten"; fi
[[ "$cors" == *"*"* ]] && bad "CORS_ORIGINS darf keinen Stern (*) enthalten"

rcpt="$(val BACKUP_AGE_RECIPIENT)"
if [[ -z "$rcpt" ]]; then
  warn "Backups sind unverschlüsselt – empfohlen: BACKUP_AGE_RECIPIENT setzen (siehe docs/BACKUP.md)"
elif [[ "$rcpt" =~ ^age1[02-9ac-hj-np-z]{58}$ ]]; then
  good "Backups werden verschlüsselt"
else
  bad "BACKUP_AGE_RECIPIENT ist kein gültiger öffentlicher age-Schlüssel"
fi
if grep -qE '^AGE-SECRET-KEY-' "$ENV_FILE" || grep -q 'AGE-SECRET-KEY-1' "$ENV_FILE"; then
  bad "Ein GEHEIMER age-Schlüssel steht in der .env – der gehört nicht auf den Server"
fi

pub="$(val VAPID_PUBLIC_KEY)"; priv="$(val VAPID_PRIVATE_KEY)"
if [[ -n "$pub" && -n "$priv" ]]; then good "Web-Push eingerichtet"
elif [[ -n "$pub$priv" ]]; then bad "Web-Push nur halb eingerichtet (öffentlichen UND privaten Schlüssel setzen)"
else warn "Web-Push nicht eingerichtet (iPhone-Meldungen brauchen ihn)"; fi

if [[ -n "$(val NTFY_URL)" ]]; then good "Überwachung meldet per ntfy"; else warn "Keine Push-Meldung bei Störungen (NTFY_URL, siehe docs/DEPLOYMENT.md)"; fi

# Nach außen offene Ports laut docker-compose.yml (wenn Docker vorhanden)
project="$(cd "$(dirname "$ENV_FILE")" && pwd)"
if command -v docker >/dev/null && [[ -f "$project/docker-compose.yml" ]]; then
  if ports="$(cd "$project" && docker compose --env-file "$ENV_FILE" config --format json 2>/dev/null \
      | python3 -c 'import json,sys; c=json.load(sys.stdin); print(" ".join("%s:%s" % (n, p.get("published")) for n,s in c["services"].items() for p in s.get("ports",[])))')"; then
    extra="$(tr ' ' '\n' <<<"$ports" | grep -v -E '^caddy:(80|443)$' | grep -v '^$' || true)"
    if [[ -z "$extra" ]]; then good "Nach außen offen: nur Caddy 80/443"; else bad "Weitere offene Ports: $extra"; fi
  else
    bad "Offene Ports konnten nicht geprüft werden (docker compose config fehlgeschlagen)"
  fi
fi

echo
if (( errors )); then echo "$errors Problem(e) – bitte beheben, bevor die App online geht."; exit 1; fi
echo "Konfiguration ist bereit für den Produktivbetrieb."
