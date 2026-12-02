#!/usr/bin/env bash
# =====================================================================
# Tests für die Betriebsskripte (ohne Server, ohne root):
#   - server-setup.sh: Firewall-Regeln eines Oracle-Images korrekt und nur einmal ergänzt;
#     Probelauf ändert nichts
#   - monitor.sh: erkennt Ausfall, veraltetes Backup und meldet nur Zustandswechsel per ntfy
#   - check-production.sh: erkennt unsichere .env-Werte
#
#   ./infrastructure/scripts/test-ops.sh
# =====================================================================
set -euo pipefail
SCRIPT_DIR="$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd)"
WORK="$(mktemp -d)"
PIDS=()
cleanup() {
  for p in "${PIDS[@]}"; do kill "$p" 2>/dev/null || true; done
  rm -rf "$WORK"
}
trap cleanup EXIT
fail() { echo "FEHLGESCHLAGEN: $*" >&2; exit 1; }
ok() { echo "✔ $*"; }

# --------------------------------------------------------------- Firewall (Oracle-Image)
cat > "$WORK/rules.v4" <<'EOF'
# CLOUD_IMG: This file was created/modified by the Cloud Image build process
# iptables configuration for Oracle Cloud Infrastructure
*filter
:INPUT ACCEPT [0:0]
:FORWARD ACCEPT [0:0]
:OUTPUT ACCEPT [0:0]
:InstanceServices - [0:0]
-A INPUT -m state --state RELATED,ESTABLISHED -j ACCEPT
-A INPUT -p icmp -j ACCEPT
-A INPUT -i lo -j ACCEPT
-A INPUT -p udp --sport 123 -j ACCEPT
-A INPUT -p tcp -m state --state NEW -m tcp --dport 22 -j ACCEPT
-A INPUT -j REJECT --reject-with icmp-host-prohibited
-A FORWARD -j REJECT --reject-with icmp-host-prohibited
-A OUTPUT -d 169.254.0.0/16 -j InstanceServices
COMMIT
EOF
cp "$WORK/rules.v4" "$WORK/original.v4"
# shellcheck source=server-setup.sh
source "$SCRIPT_DIR/server-setup.sh"
# shellcheck disable=SC2034  # wird von is_oracle_image (server-setup.sh) gelesen
IPTABLES_RULES="$WORK/rules.v4"
is_oracle_image || fail "Oracle-Image nicht erkannt"
patch_iptables_rules "$WORK/rules.v4" || fail "Regeln wurden nicht ergänzt"
accept_line=$(grep -n -- '--dports 80,443' "$WORK/rules.v4" | cut -d: -f1)
udp_line=$(grep -n -- '--dport 443 -m comment' "$WORK/rules.v4" | cut -d: -f1)
reject_line=$(grep -n -- '^-A INPUT -j REJECT' "$WORK/rules.v4" | cut -d: -f1)
ssh_line=$(grep -n -- '--dport 22' "$WORK/rules.v4" | cut -d: -f1)
[[ -n "$accept_line" && -n "$udp_line" ]] || fail "ACCEPT-Regeln fehlen"
(( ssh_line < accept_line && accept_line < reject_line && udp_line < reject_line )) || fail "Reihenfolge falsch"
if patch_iptables_rules "$WORK/rules.v4"; then fail "zweiter Lauf hat erneut geändert"; fi
[[ $(grep -c "saanmi-app" "$WORK/rules.v4") -eq 2 ]] || fail "Regeln doppelt"
diff <(grep -v saanmi-app "$WORK/rules.v4") "$WORK/original.v4" >/dev/null || fail "andere Zeilen verändert"
if command -v iptables-restore >/dev/null && iptables-restore --test < "$WORK/rules.v4" 2>/dev/null; then
  ok "Firewall: Syntax von iptables-restore akzeptiert"
else
  echo "  (iptables-restore --test hier nicht möglich – Syntaxprüfung übersprungen)"
fi
ok "Firewall: 80/443 vor der REJECT-Regel ergänzt, SSH unverändert, zweiter Lauf ändert nichts"

if [[ -f /etc/os-release ]] && grep -q '^ID=ubuntu' /etc/os-release; then
  snapshot() { { find /etc/apt/apt.conf.d /etc/ssh/sshd_config.d /etc/docker /swapfile -printf '%p %s %T@\n' 2>/dev/null || true; } | sort | md5sum; }
  before="$(snapshot)"
  out="$(IPTABLES_RULES="$WORK/rules.v4" bash "$SCRIPT_DIR/server-setup.sh" --dry-run 2>&1)"
  after="$(snapshot)"
  [[ "$before" == "$after" ]] || fail "Probelauf hat Dateien verändert"
  grep -q "(Probelauf)" <<<"$out" || fail "Probelauf ohne Ausgabe"
  grep -q "Oracle-Image erkannt" <<<"$out" || fail "Probelauf erkennt Oracle-Regeln nicht"
  ok "Probelauf auf Ubuntu: zeigt Schritte, verändert nichts"
fi

# --------------------------------------------------------------- Überwachung
PORT=$(( 20000 + RANDOM % 20000 ))
mkdir -p "$WORK/www/api/v1/health" "$WORK/ntfy"
echo '{"status":"ok","database":"ok"}' > "$WORK/www/api/v1/health/ready"
python3 -m http.server "$PORT" --bind 127.0.0.1 --directory "$WORK/www" >/dev/null 2>&1 &
PIDS+=($!)
NPORT=$(( PORT + 1 ))
python3 - "$NPORT" "$WORK/ntfy" <<'PY' >/dev/null 2>&1 &
import http.server, sys, os, time
port, out = int(sys.argv[1]), sys.argv[2]
class H(http.server.BaseHTTPRequestHandler):
    def do_POST(self):
        body = self.rfile.read(int(self.headers.get("Content-Length", 0))).decode()
        with open(os.path.join(out, f"{time.time_ns()}.txt"), "w") as f:
            f.write(self.headers.get("Title", "") + "\n" + body)
        self.send_response(200); self.end_headers()
    def log_message(self, *a): pass
http.server.HTTPServer(("127.0.0.1", port), H).serve_forever()
PY
PIDS+=($!)
sleep 1
mkdir -p "$WORK/backups/saanmi-20261202-031500"
mon() {
  MONITOR_NO_ENV=1 MONITOR_HEALTH_URL="http://127.0.0.1:$PORT/api/v1/health/ready" \
    BACKUP_DIR="$WORK/backups" MONITOR_STATE_FILE="$WORK/state" MONITOR_CONTAINERS=0 MONITOR_CERT=0 \
    MONITOR_LABEL="Test" NTFY_URL="http://127.0.0.1:$NPORT/saanmi-test" MONITOR_DISK_PERCENT=100 \
    bash "$SCRIPT_DIR/monitor.sh" >/dev/null 2>&1
}
count() { find "$WORK/ntfy" -type f | wc -l; }

mon || fail "Überwachung meldet Fehler, obwohl alles läuft"
[[ $(count) -eq 0 ]] || fail "Meldung ohne Zustandswechsel"
ok "Überwachung: alles in Ordnung -> keine Meldung"

echo '{"status":"error","database":"error"}' > "$WORK/www/api/v1/health/ready"
if mon; then fail "Datenbankfehler nicht erkannt"; fi
[[ $(count) -eq 1 ]] || fail "keine Problem-Meldung"
grep -q "Test: Problem" "$WORK"/ntfy/*.txt || fail "Titel der Meldung falsch"
grep -q "App meldet ein Problem" "$WORK"/ntfy/*.txt || fail "Inhalt der Meldung falsch"
mon || true
[[ $(count) -eq 1 ]] || fail "gleiches Problem doppelt gemeldet"
ok "Überwachung: Datenbankfehler gemeldet – und nur einmal"

touch -d '30 hours ago' "$WORK/backups/saanmi-20261202-031500"
mon || true
[[ $(count) -eq 2 ]] || fail "zusätzliches Problem (Backup) nicht gemeldet"
grep -q "Letztes Backup ist 30 Stunden alt" "$WORK"/ntfy/*.txt || fail "Backup-Alter fehlt in der Meldung"
ok "Überwachung: veraltetes Backup erkannt (neuer Zustand -> neue Meldung)"

echo '{"status":"ok","database":"ok"}' > "$WORK/www/api/v1/health/ready"
touch "$WORK/backups/saanmi-20261202-031500"
mon || fail "nach Behebung weiter Fehler"
[[ $(count) -eq 3 ]] || fail "keine Entwarnung"
grep -q "wieder in Ordnung" "$WORK"/ntfy/*.txt || fail "Entwarnung fehlt"
ok "Überwachung: Entwarnung 'wieder in Ordnung'"

kill "${PIDS[0]}"; sleep 0.5
if mon; then fail "Ausfall nicht erkannt"; fi
grep -q "App nicht erreichbar" "$WORK"/ntfy/*.txt || fail "Ausfall nicht gemeldet"
ok "Überwachung: App nicht erreichbar -> Meldung"

# --------------------------------------------------------------- Produktions-Check
cp "$SCRIPT_DIR/../../.env.example" "$WORK/.env.bad"
if bash "$SCRIPT_DIR/check-production.sh" "$WORK/.env.bad" >/dev/null 2>&1; then
  fail "Beispielwerte (CHANGE_ME) wurden akzeptiert"
fi
{
  echo "SAANMI_ENV=production"
  echo "SAANMI_DOMAIN=familie-test.duckdns.org"
  echo "ACME_EMAIL=familie@example.de"
  echo "POSTGRES_DB=saanmi"
  echo "POSTGRES_ADMIN_USER=saanmi_admin"
  echo "POSTGRES_ADMIN_PASSWORD=$(openssl rand -hex 32)"
  echo "POSTGRES_USER=saanmi"
  echo "POSTGRES_PASSWORD=$(openssl rand -hex 32)"
  echo "SECRET_KEY=$(openssl rand -hex 32)"
  echo "CORS_ORIGINS=https://familie-test.duckdns.org"
  if command -v age-keygen >/dev/null; then
    echo "BACKUP_AGE_RECIPIENT=$(age-keygen 2>/dev/null | grep -o 'age1[a-z0-9]*' | head -1)"
  fi
} > "$WORK/.env.good"
chmod 600 "$WORK/.env.good"
bash "$SCRIPT_DIR/check-production.sh" "$WORK/.env.good" >/dev/null || fail "gültige Konfiguration abgelehnt"
chmod 644 "$WORK/.env.good"
if bash "$SCRIPT_DIR/check-production.sh" "$WORK/.env.good" >/dev/null 2>&1; then fail "lesbare .env akzeptiert"; fi
chmod 600 "$WORK/.env.good"
sed -i 's/^SECRET_KEY=.*/SECRET_KEY=kurz/' "$WORK/.env.good"
if bash "$SCRIPT_DIR/check-production.sh" "$WORK/.env.good" >/dev/null 2>&1; then fail "zu kurzer Schlüssel akzeptiert"; fi
sed -i 's/^SECRET_KEY=.*/SECRET_KEY=0123456789abcdef0123456789abcdef/' "$WORK/.env.good"
echo "AGE_KEY=AGE-SECRET-KEY-1QQQQ" >> "$WORK/.env.good"
if bash "$SCRIPT_DIR/check-production.sh" "$WORK/.env.good" >/dev/null 2>&1; then fail "geheimer Backup-Schlüssel in .env akzeptiert"; fi
ok "Produktions-Check: Beispielwerte, lesbare .env, kurze Schlüssel und geheime Backup-Schlüssel werden abgelehnt"

# --------------------------------------------------------------- .env erzeugen
if command -v age-keygen >/dev/null; then
  out="$(bash "$SCRIPT_DIR/init-env.sh" --domain familie-test.duckdns.org --email test@example.de --ntfy --output "$WORK/init.env")"
  [[ "$(stat -c %a "$WORK/init.env")" == "600" ]] || fail "erzeugte .env ist nicht 600"
  bash "$SCRIPT_DIR/check-production.sh" "$WORK/init.env" >/dev/null || fail "erzeugte .env besteht den Produktions-Check nicht"
  grep -q "AGE-SECRET-KEY" "$WORK/init.env" && fail "geheimer Schlüssel in der .env gespeichert"
  secret="$(grep -o 'AGE-SECRET-KEY-[0-9A-Z]*' <<<"$out")"
  pub="$(grep '^BACKUP_AGE_RECIPIENT=' "$WORK/init.env" | cut -d= -f2)"
  [[ "$(echo geheim | age -r "$pub" | age -d -i <(echo "$secret"))" == "geheim" ]] || fail "Schlüsselpaar passt nicht"
  if bash "$SCRIPT_DIR/init-env.sh" --domain x.duckdns.org --email t@e.de --output "$WORK/init.env" >/dev/null 2>&1; then
    fail "vorhandene .env überschrieben"
  fi
  ok "init-env: sichere .env (600), besteht den Check, geheimer Backup-Schlüssel nur angezeigt und passend"
fi

echo "ERGEBNIS: Betriebsskripte erfolgreich getestet."
