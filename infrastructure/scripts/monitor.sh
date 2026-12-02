#!/usr/bin/env bash
# =====================================================================
# SaAnMi APP – Überwachung (alle 5 Minuten per systemd-Timer)
#
# Prüft:
#   - Erreichbarkeit über HTTPS: /api/v1/health/ready (Datenbank inklusive)
#   - Container: läuft jeder Dienst, ist er „healthy“?
#   - Speicherplatz (Warnung ab MONITOR_DISK_PERCENT, Standard 85 %)
#   - Alter des neuesten Backups (Warnung ab 26 Stunden)
#   - Gültigkeit des HTTPS-Zertifikats (Warnung unter 14 Tagen)
#
# Meldet nur ZUSTANDSWECHSEL (Problem neu / wieder in Ordnung) – keine Dauerbeschallung.
# Optional per Push aufs Handy über ntfy (kostenlos, ohne Konto):
#   NTFY_URL=https://ntfy.sh/<langer-zufälliger-themenname>   (in .env)
# Meldungen enthalten keine Familiendaten, nur den technischen Zustand.
#
# Ergebnis: Exit-Code 0 = alles in Ordnung, 1 = mindestens ein Problem.
# =====================================================================
set -uo pipefail

SCRIPT_DIR="$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd)"
PROJECT_DIR="${PROJECT_DIR:-$(cd "$SCRIPT_DIR/../.." && pwd)}"
if [[ -f "$PROJECT_DIR/.env" && -z "${MONITOR_NO_ENV:-}" ]]; then
  set -a
  # shellcheck disable=SC1091
  source "$PROJECT_DIR/.env"
  set +a
fi

HEALTH_URL="${MONITOR_HEALTH_URL:-https://${SAANMI_DOMAIN:-localhost}/api/v1/health/ready}"
BACKUP_DIR="${BACKUP_DIR:-/srv/saanmi/backups}"
STATE_FILE="${MONITOR_STATE_FILE:-$BACKUP_DIR/.monitor-state}"
DISK_PATH="${MONITOR_DISK_PATH:-/}"
DISK_LIMIT="${MONITOR_DISK_PERCENT:-85}"
BACKUP_MAX_HOURS="${MONITOR_BACKUP_HOURS:-26}"
CERT_MIN_DAYS="${MONITOR_CERT_DAYS:-14}"
CHECK_CONTAINERS="${MONITOR_CONTAINERS:-1}"
CHECK_CERT="${MONITOR_CERT:-1}"
SERVICES="${MONITOR_SERVICES:-db api worker caddy}"
HOST_LABEL="${MONITOR_LABEL:-SaAnMi ${SAANMI_DOMAIN:-Server}}"

problems=()
add() { problems+=("$1"); }

# --- Erreichbarkeit -------------------------------------------------------
body="$(curl -fsS --max-time 15 "$HEALTH_URL" 2>/dev/null)"
if [[ -z "$body" ]]; then
  add "App nicht erreichbar ($HEALTH_URL)"
elif ! grep -q '"status":"ok"' <<<"$body"; then
  add "App meldet ein Problem: $(head -c 200 <<<"$body")"
fi

# --- Container ------------------------------------------------------------
if [[ "$CHECK_CONTAINERS" == "1" ]]; then
  for svc in $SERVICES; do
    cid="$(docker compose --project-directory "$PROJECT_DIR" ps -q "$svc" 2>/dev/null)"
    if [[ -z "$cid" ]]; then
      add "Dienst $svc läuft nicht"
      continue
    fi
    st="$(docker inspect -f '{{.State.Status}} {{if .State.Health}}{{.State.Health.Status}}{{end}}' "$cid" 2>/dev/null)"
    case "$st" in
      "running healthy" | "running ") ;;
      *) add "Dienst $svc: ${st:-unbekannt}" ;;
    esac
  done
fi

# --- Speicherplatz --------------------------------------------------------
used="$(df -P "$DISK_PATH" | awk 'NR==2 {gsub("%","",$5); print $5}')"
if [[ -n "$used" ]] && (( used >= DISK_LIMIT )); then
  add "Speicher zu ${used} % belegt ($DISK_PATH)"
fi

# --- Backup ---------------------------------------------------------------
newest="$(find "$BACKUP_DIR" -maxdepth 1 -type d -name 'saanmi-*' ! -name '*.partial' -printf '%T@\n' 2>/dev/null | sort -n | tail -1)"
if [[ -z "$newest" ]]; then
  add "Kein Backup gefunden in $BACKUP_DIR"
else
  age_h=$(( ($(date +%s) - ${newest%.*}) / 3600 ))
  (( age_h >= BACKUP_MAX_HOURS )) && add "Letztes Backup ist ${age_h} Stunden alt"
fi

# --- Zertifikat -----------------------------------------------------------
if [[ "$CHECK_CERT" == "1" && -n "${SAANMI_DOMAIN:-}" ]]; then
  end="$(echo | openssl s_client -servername "$SAANMI_DOMAIN" -connect "$SAANMI_DOMAIN:443" 2>/dev/null \
    | openssl x509 -noout -enddate 2>/dev/null | cut -d= -f2)"
  if [[ -z "$end" ]]; then
    add "HTTPS-Zertifikat nicht lesbar"
  else
    days=$(( ($(date -d "$end" +%s) - $(date +%s)) / 86400 ))
    (( days < CERT_MIN_DAYS )) && add "HTTPS-Zertifikat läuft in $days Tagen ab"
  fi
fi

# --- Auswertung: nur Zustandswechsel melden --------------------------------
now_state="ok"
(( ${#problems[@]} )) && now_state="$(printf '%s\n' "${problems[@]}" | sort | sha256sum | cut -c1-16)"
old_state="$(cat "$STATE_FILE" 2>/dev/null || echo ok)"

notify() {
  local title="$1" msg="$2" prio="$3"
  echo "[$(date '+%F %T')] $title: $msg"
  if [[ -n "${NTFY_URL:-}" ]]; then
    curl -fsS --max-time 10 -H "Title: $title" -H "Priority: $prio" -H "Tags: saanmi" \
      -d "$msg" "$NTFY_URL" >/dev/null 2>&1 || echo "[monitor] ntfy nicht erreichbar"
  fi
}

if [[ "$now_state" != "$old_state" ]]; then
  if [[ "$now_state" == "ok" ]]; then
    notify "$HOST_LABEL: wieder in Ordnung" "Alle Prüfungen bestanden." "default"
  else
    notify "$HOST_LABEL: Problem" "$(printf '%s\n' "${problems[@]}")" "high"
  fi
  mkdir -p "$(dirname "$STATE_FILE")"
  echo "$now_state" > "$STATE_FILE"
fi

if (( ${#problems[@]} )); then
  printf '[monitor] %s\n' "${problems[@]}" >&2
  exit 1
fi
exit 0
