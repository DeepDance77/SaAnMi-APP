#!/usr/bin/env bash
# =====================================================================
# SaAnMi APP – zeitgesteuerte Abläufe einrichten (systemd-Timer)
#
#   sudo ./infrastructure/scripts/install-timers.sh
#
#   saanmi-backup.timer   täglich 03:15 (verpasste Läufe werden nachgeholt)
#   saanmi-monitor.timer  alle 5 Minuten
#   saanmi-duckdns.timer  alle 10 Minuten (nur, wenn DUCKDNS_TOKEN in .env steht)
#
# Protokolle: journalctl -u saanmi-backup   (bzw. -monitor, -duckdns)
# Entfernen:  sudo ./infrastructure/scripts/install-timers.sh --remove
# =====================================================================
set -euo pipefail
SCRIPT_DIR="$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd)"
PROJECT_DIR="$(cd "$SCRIPT_DIR/../.." && pwd)"
UNIT_DIR="${UNIT_DIR:-/etc/systemd/system}"
RUN_USER="${SUDO_USER:-${USER:-ubuntu}}"
NO_SYSTEMCTL="${NO_SYSTEMCTL:-0}"

sysctl_() { [[ "$NO_SYSTEMCTL" == "1" ]] || systemctl "$@"; }

if [[ "${1:-}" == "--remove" ]]; then
  for t in backup monitor duckdns; do
    sysctl_ disable --now "saanmi-$t.timer" 2>/dev/null || true
    rm -f "$UNIT_DIR/saanmi-$t.service" "$UNIT_DIR/saanmi-$t.timer"
  done
  sysctl_ daemon-reload
  echo "Timer entfernt."
  exit 0
fi

unit() { # name, beschreibung, skript
  cat > "$UNIT_DIR/saanmi-$1.service" <<EOF
[Unit]
Description=SaAnMi APP – $2
After=docker.service network-online.target
Wants=network-online.target

[Service]
Type=oneshot
User=$RUN_USER
WorkingDirectory=$PROJECT_DIR
ExecStart=$PROJECT_DIR/infrastructure/scripts/$3
Nice=10
EOF
}
timer() { # name, OnCalendar, beschreibung
  cat > "$UNIT_DIR/saanmi-$1.timer" <<EOF
[Unit]
Description=SaAnMi APP – $3 (Zeitplan)

[Timer]
OnCalendar=$2
Persistent=true
RandomizedDelaySec=60

[Install]
WantedBy=timers.target
EOF
}

unit backup "tägliches Backup" backup.sh
timer backup "*-*-* 03:15:00" "tägliches Backup"
unit monitor "Überwachung" monitor.sh
timer monitor "*:0/5" "Überwachung"
names=(backup monitor)
if grep -qE '^DUCKDNS_TOKEN=.+' "$PROJECT_DIR/.env" 2>/dev/null; then
  unit duckdns "DuckDNS aktualisieren" duckdns.sh
  timer duckdns "*:0/10" "DuckDNS aktualisieren"
  names+=(duckdns)
fi

sysctl_ daemon-reload
for t in "${names[@]}"; do
  sysctl_ enable --now "saanmi-$t.timer"
done
echo "Eingerichtet: ${names[*]} (läuft als Benutzer $RUN_USER)"
[[ "$NO_SYSTEMCTL" == "1" ]] || systemctl list-timers 'saanmi-*' --no-pager
