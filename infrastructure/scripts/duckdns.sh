#!/usr/bin/env bash
# =====================================================================
# SaAnMi APP – DuckDNS-Eintrag aktuell halten (kostenlose Subdomain)
#
# Nötig nur, falls sich die öffentliche IP des Servers ändern kann.
# Werte in .env:
#   DUCKDNS_DOMAIN=familie-muster        (ohne .duckdns.org)
#   DUCKDNS_TOKEN=…                      (geheim, von duckdns.org)
# Ohne diese Werte tut das Skript nichts.
# =====================================================================
set -uo pipefail
SCRIPT_DIR="$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd)"
PROJECT_DIR="${PROJECT_DIR:-$(cd "$SCRIPT_DIR/../.." && pwd)}"
if [[ -f "$PROJECT_DIR/.env" ]]; then
  set -a
  # shellcheck disable=SC1091
  source "$PROJECT_DIR/.env"
  set +a
fi
if [[ -z "${DUCKDNS_DOMAIN:-}" || -z "${DUCKDNS_TOKEN:-}" ]]; then
  echo "[duckdns] nicht eingerichtet (DUCKDNS_DOMAIN/DUCKDNS_TOKEN fehlen) – nichts zu tun"
  exit 0
fi
# Token nicht in der Prozessliste zeigen: URL über stdin an curl übergeben
answer="$(printf 'url = "https://www.duckdns.org/update?domains=%s&token=%s&ip="\n' "$DUCKDNS_DOMAIN" "$DUCKDNS_TOKEN" \
  | curl -fsS --max-time 20 -K - 2>/dev/null)"
if [[ "$answer" == OK* ]]; then
  echo "[duckdns] $DUCKDNS_DOMAIN.duckdns.org aktualisiert"
else
  echo "[duckdns] Aktualisierung fehlgeschlagen: ${answer:-keine Antwort}" >&2
  exit 1
fi
