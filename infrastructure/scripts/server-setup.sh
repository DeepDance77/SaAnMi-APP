#!/usr/bin/env bash
# =====================================================================
# SaAnMi APP – Server einmalig vorbereiten (Ubuntu 24.04, arm64 oder amd64)
#
#   sudo ./infrastructure/scripts/server-setup.sh            # ausführen
#   sudo ./infrastructure/scripts/server-setup.sh --dry-run  # nur anzeigen, was passieren würde
#
# Was das Skript tut (mehrfach ausführbar, ändert nur Fehlendes):
#   1. Systemupdates, Grundpakete, automatische Sicherheitsupdates
#   2. Docker aus dem offiziellen Repository, Protokollgröße begrenzt
#   3. Firewall: nur SSH (22), HTTP (80), HTTPS (443 TCP/UDP)
#        - Oracle-Ubuntu-Images: Regeln in /etc/iptables/rules.v4 (UFW wirkt dort nicht)
#        - sonst: UFW
#   4. fail2ban gegen SSH-Rateversuche
#   5. SSH: Passwort-Anmeldung aus (nur, wenn ein SSH-Schlüssel hinterlegt ist)
#   6. Auslagerungsdatei 2 GB (falls keine vorhanden)
#   7. Verzeichnisse /srv/saanmi/{app,backups}
#
# Es installiert NICHTS anderes und verändert keine fremden Dienste.
# =====================================================================
set -euo pipefail

DRY_RUN=0
[[ "${1:-}" == "--dry-run" ]] && DRY_RUN=1

IPTABLES_RULES="${IPTABLES_RULES:-/etc/iptables/rules.v4}"
IPTABLES_RULES6="${IPTABLES_RULES6:-/etc/iptables/rules.v6}"
SAANMI_ROOT="${SAANMI_ROOT:-/srv/saanmi}"
OWNER="${SUDO_USER:-${USER:-ubuntu}}"

log() { echo "[setup] $*"; }
run() {
  if (( DRY_RUN )); then echo "  (Probelauf) $*"; else "$@"; fi
}

# ---------------------------------------------------------------------
# Firewall-Regeln von Oracle-Images: ACCEPT für 80/443 vor die erste REJECT-Zeile setzen.
# Gibt 0 zurück, wenn etwas geändert wurde, 1 wenn schon alles stimmt.
# (Eigene Funktion, damit sie ohne Server getestet werden kann.)
# ---------------------------------------------------------------------
SAANMI_MARK="saanmi-app"
patch_iptables_rules() {
  local file="$1" tmp
  [[ -f "$file" ]] || return 1
  if grep -q -- "--comment $SAANMI_MARK" "$file" || grep -q -- "--comment \"$SAANMI_MARK\"" "$file"; then
    return 1
  fi
  grep -q -- '^-A INPUT -j REJECT' "$file" || return 1
  tmp="$(mktemp)"
  awk -v mark="$SAANMI_MARK" '
    !done && /^-A INPUT -j REJECT/ {
      print "-A INPUT -p tcp -m state --state NEW -m multiport --dports 80,443 -m comment --comment " mark " -j ACCEPT"
      print "-A INPUT -p udp -m udp --dport 443 -m comment --comment " mark " -j ACCEPT"
      done = 1
    }
    { print }
  ' "$file" > "$tmp"
  cat "$tmp" > "$file"
  rm -f "$tmp"
  return 0
}

is_oracle_image() {
  [[ -f "$IPTABLES_RULES" ]] && grep -q -i 'oracle cloud infrastructure\|InstanceServices' "$IPTABLES_RULES"
}

main() {
  if (( ! DRY_RUN )) && [[ $EUID -ne 0 ]]; then
    echo "Bitte mit sudo ausführen." >&2
    exit 1
  fi
  # shellcheck disable=SC1091
  . /etc/os-release
  if [[ "${ID:-}" != "ubuntu" ]]; then
    echo "Dieses Skript ist für Ubuntu gedacht (gefunden: ${PRETTY_NAME:-unbekannt})." >&2
    exit 1
  fi
  [[ "${VERSION_ID:-}" == "24.04" ]] || log "Hinweis: getestet für Ubuntu 24.04, gefunden ${VERSION_ID:-?}"
  local arch
  arch="$(dpkg --print-architecture)"
  log "System: ${PRETTY_NAME} (${arch}), Benutzer für Docker: ${OWNER}"

  # 1. Updates und Grundpakete
  export DEBIAN_FRONTEND=noninteractive
  run apt-get update -q
  run apt-get -y -q full-upgrade
  run apt-get install -y -q ca-certificates curl git gnupg fail2ban unattended-upgrades age openssl
  log "Automatische Sicherheitsupdates (Neustart bei Bedarf um 04:30)"
  if (( DRY_RUN )); then
    echo "  (Probelauf) schreibe /etc/apt/apt.conf.d/52saanmi-unattended"
  else
    cat > /etc/apt/apt.conf.d/52saanmi-unattended <<'EOF'
// SaAnMi APP: Sicherheitsupdates automatisch einspielen
APT::Periodic::Update-Package-Lists "1";
APT::Periodic::Unattended-Upgrade "1";
Unattended-Upgrade::Automatic-Reboot "true";
Unattended-Upgrade::Automatic-Reboot-Time "04:30";
EOF
  fi

  # 2. Docker
  if command -v docker >/dev/null 2>&1; then
    log "Docker ist bereits installiert: $(docker --version)"
  else
    log "Installiere Docker (offizielles Repository)"
    run install -m 0755 -d /etc/apt/keyrings
    run sh -c 'curl -fsSL https://download.docker.com/linux/ubuntu/gpg | gpg --dearmor --yes -o /etc/apt/keyrings/docker.gpg'
    run sh -c "echo 'deb [arch=${arch} signed-by=/etc/apt/keyrings/docker.gpg] https://download.docker.com/linux/ubuntu ${VERSION_CODENAME} stable' > /etc/apt/sources.list.d/docker.list"
    run apt-get update -q
    run apt-get install -y -q docker-ce docker-ce-cli containerd.io docker-buildx-plugin docker-compose-plugin
  fi
  if [[ ! -f /etc/docker/daemon.json ]]; then
    log "Docker-Protokolle begrenzen (5 × 10 MB je Container)"
    run mkdir -p /etc/docker
    if (( ! DRY_RUN )); then
      printf '{\n  "log-driver": "json-file",\n  "log-opts": { "max-size": "10m", "max-file": "5" }\n}\n' > /etc/docker/daemon.json
      systemctl restart docker || true
    fi
  fi
  run usermod -aG docker "$OWNER"

  # 3. Firewall
  if is_oracle_image; then
    log "Oracle-Image erkannt: öffne 80/443 in $IPTABLES_RULES"
    if (( DRY_RUN )); then
      echo "  (Probelauf) ergänze ACCEPT-Regeln für 80/443 vor der REJECT-Regel"
    else
      local changed=0
      patch_iptables_rules "$IPTABLES_RULES" && changed=1
      patch_iptables_rules "$IPTABLES_RULES6" && changed=1
      if (( changed )); then
        iptables-restore < "$IPTABLES_RULES"
        [[ -f "$IPTABLES_RULES6" ]] && ip6tables-restore < "$IPTABLES_RULES6"
        # Docker setzt seine Regeln beim Start neu; nach dem Neuladen deshalb Docker neu starten
        systemctl restart docker || true
      else
        log "Regeln sind bereits vorhanden."
      fi
    fi
    log "Wichtig: In der Oracle-Konsole (Security List) müssen 80/TCP, 443/TCP und 443/UDP ebenfalls offen sein."
  else
    log "Firewall mit UFW: nur 22, 80, 443"
    run apt-get install -y -q ufw
    run ufw default deny incoming
    run ufw default allow outgoing
    run ufw allow 22/tcp
    run ufw allow 80/tcp
    run ufw allow 443/tcp
    run ufw allow 443/udp
    run ufw --force enable
  fi

  # 4. fail2ban (Ubuntu aktiviert den SSH-Schutz standardmäßig)
  run systemctl enable --now fail2ban

  # 5. SSH nur mit Schlüssel – aber nur, wenn ein Schlüssel hinterlegt ist (sonst sperrt man sich aus)
  local keys
  keys="$(getent passwd "$OWNER" | cut -d: -f6)/.ssh/authorized_keys"
  if [[ -s "$keys" ]]; then
    if (( DRY_RUN )); then
      echo "  (Probelauf) schreibe /etc/ssh/sshd_config.d/50-saanmi.conf (PasswordAuthentication no)"
    elif [[ ! -f /etc/ssh/sshd_config.d/50-saanmi.conf ]]; then
      printf 'PasswordAuthentication no\nKbdInteractiveAuthentication no\nPermitRootLogin no\n' \
        > /etc/ssh/sshd_config.d/50-saanmi.conf
      sshd -t && systemctl reload ssh
      log "SSH: Anmeldung nur noch mit Schlüssel."
    fi
  else
    log "WARNUNG: Kein SSH-Schlüssel in $keys – Passwort-Anmeldung bleibt unverändert."
  fi

  # 6. Auslagerungsdatei
  if [[ -z "$(swapon --show --noheadings 2>/dev/null)" ]]; then
    log "Lege 2 GB Auslagerungsdatei an"
    run fallocate -l 2G /swapfile
    run chmod 600 /swapfile
    run mkswap /swapfile
    run swapon /swapfile
    if (( ! DRY_RUN )) && ! grep -q '^/swapfile' /etc/fstab; then
      echo '/swapfile none swap sw 0 0' >> /etc/fstab
    fi
  fi

  # 7. Verzeichnisse
  run mkdir -p "$SAANMI_ROOT/app" "$SAANMI_ROOT/backups"
  run chown "$OWNER":"$OWNER" "$SAANMI_ROOT" "$SAANMI_ROOT/app" "$SAANMI_ROOT/backups"
  run chmod 700 "$SAANMI_ROOT/backups"

  log "Fertig. Bitte einmal ab- und wieder anmelden (Docker-Gruppe), dann weiter mit docs/DEPLOYMENT.md."
}

# Beim Einbinden (Tests) nur die Funktionen laden
if [[ "${BASH_SOURCE[0]}" == "$0" ]]; then
  main "$@"
fi
