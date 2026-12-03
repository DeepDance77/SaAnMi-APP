#!/usr/bin/env bash
# SaAnMi APP – kostenlosen ARM-Server bei Oracle anlegen, mit automatischen Wiederholungen
# bei "Out of capacity". Läuft in der Oracle Cloud Shell (dort ist die oci-CLI angemeldet).
#
#   bash oci-create-instance.sh
#
# Versucht reihum alle Availability Domains, zuerst 2 OCPU/12 GB, dann 1 OCPU/6 GB
# (beides im Always-Free-Rahmen), wartet zwischen den Versuchen (GAP) und Runden (WAIT)
# und hört auf, sobald ein Server läuft. Legt nie einen zweiten an. Abbrechen mit Strg+C.
# Die Cloud Shell endet nach 60 Minuten ohne Eingabe – dann einfach neu starten.
set -uo pipefail

NAME="${NAME:-saanmi}"
SUBNET_NAME="${SUBNET_NAME:-public subnet-saanmi-vcn}"
KEY="${KEY:-$HOME/.ssh/saanmi.pub}"
WAIT="${WAIT:-60}"   # Pause zwischen den Runden (Sekunden)
GAP="${GAP:-0}"      # optionale Pause zwischen einzelnen Versuchen
SIZES="${SIZES:-2:12 1:6}"
C="${OCI_TENANCY:?OCI_TENANCY fehlt – bitte in der Oracle Cloud Shell ausführen}"

[[ -f "$KEY" ]] || { echo "SSH-Schlüssel $KEY fehlt"; exit 1; }

existing() {
  for st in RUNNING PROVISIONING STARTING; do
    oci compute instance list -c "$C" --display-name "$NAME" --lifecycle-state "$st" \
      --query 'data[0].id' --raw-output 2>/dev/null | grep -m1 '^ocid1' && return 0
  done
  return 1
}

if id="$(existing)"; then echo "Server '$NAME' gibt es schon ($id) – nichts zu tun."; exit 0; fi

SUBNET="$(oci network subnet list -c "$C" --display-name "$SUBNET_NAME" --query 'data[0].id' --raw-output)"
[[ "$SUBNET" == ocid1* ]] || { echo "Subnetz '$SUBNET_NAME' nicht gefunden"; exit 1; }
IMAGE="$(oci compute image list -c "$C" --operating-system "Canonical Ubuntu" --operating-system-version "24.04" \
  --shape VM.Standard.A1.Flex --sort-by TIMECREATED --sort-order DESC --all \
  --query "data[?!contains(\"display-name\", 'Minimal')] | [0].id" --raw-output)"
[[ "$IMAGE" == ocid1* ]] || { echo "Ubuntu-24.04-Image nicht gefunden"; exit 1; }
mapfile -t ADS < <(oci iam availability-domain list -c "$C" --query 'data[].name' --output json \
  | python3 -c 'import json, sys; print("\n".join(json.load(sys.stdin)))')
(( ${#ADS[@]} )) || { echo "Keine Availability Domains gefunden"; exit 1; }
echo "Subnetz und Ubuntu-24.04-Image gefunden, ${#ADS[@]} Availability Domains. Los geht's."

round=0
while true; do
  round=$((round + 1))
  for size in $SIZES; do
    ocpus="${size%%:*}" mem="${size##*:}"
    for ad in "${ADS[@]}"; do
      printf '[%s] Runde %d: %s OCPU/%s GB in %s … ' "$(date +%H:%M:%S)" "$round" "$ocpus" "$mem" "${ad##*:}"
      if out="$(oci compute instance launch -c "$C" --availability-domain "$ad" --display-name "$NAME" \
        --shape VM.Standard.A1.Flex --shape-config "{\"ocpus\": $ocpus, \"memoryInGBs\": $mem}" \
        --image-id "$IMAGE" --subnet-id "$SUBNET" --assign-public-ip true \
        --ssh-authorized-keys-file "$KEY" --wait-for-state RUNNING --max-wait-seconds 900 2>&1)"; then
        echo "GESCHAFFT!"
        id="$(existing)"
        ip="$(oci compute instance list-vnics --instance-id "$id" --query 'data[0]."public-ip"' --raw-output)"
        echo
        echo "Server läuft: $ocpus OCPU / $mem GB, öffentliche IP: $ip"
        echo "Verbinden mit:  ssh -i ~/.ssh/saanmi ubuntu@$ip"
        exit 0
      elif grep -qi "capacity" <<<"$out"; then
        echo "voll"; sleep "$GAP"
      elif grep -qiE "TooManyRequests|429" <<<"$out"; then
        echo "zu viele Anfragen – kurze Pause"; sleep 120
      else
        echo "FEHLER:"; echo "$out" | tail -15
        if id="$(existing)"; then echo "Server existiert trotzdem ($id)."; fi
        exit 1
      fi
    done
  done
  sleep $((WAIT + RANDOM % 30))
done
