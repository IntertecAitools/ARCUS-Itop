#!/usr/bin/env bash
# HA-06 pod kill: deletes a web and a bff pod every 20 s, 5 rounds. Pass: no outage
# longer than MAX_OUTAGE_S (default 2 s) and no other container restarts.
. "$(dirname "$0")/lib.sh"
before=$(restarts); probe_start
for round in 1 2 3 4 5; do
  for c in web bff; do p=$(pods "$c" | shuf -n1); log "round $round: delete $p"; $K delete pod "$p" --wait=false >/dev/null; done
  sleep 20
done
wait_ready
probe_stop "pod kill (web+bff x5)" "${MAX_OUTAGE_S:-2}" "$before" yes
