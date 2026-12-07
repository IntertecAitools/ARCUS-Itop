#!/usr/bin/env bash
# Shared helpers for the HA failure tests (HA-06). Sourced, not run.
#
# Environment:
#   NS (arcus)  RELEASE (arcus)  RESULTS (results.md)  MAX_OUTAGE_S (per test)
#   PROBE_USER / PROBE_PASSWORD  an agent account: the prober then also signs in and
#                                lists incidents (web -> bff -> engine -> database);
#                                without them it checks web -> bff only.
#   CLUSTER  kind (default) | real  -- "kind" stops nodes with `docker stop`; on a
#            real cluster the node tests print what to do and wait for you.
set -euo pipefail
NS=${NS:-arcus}
RELEASE=${RELEASE:-arcus}
RESULTS=${RESULTS:-results.md}
CLUSTER=${CLUSTER:-kind}
PROBE_IMAGE=${PROBE_IMAGE:-curlimages/curl:8.17.0}
WEB="http://$RELEASE-web.$NS.svc"
K="kubectl -n $NS"

log() { printf '%s  %s\n' "$(date -u +%H:%M:%S)" "$*" >&2; }

# Pods of one component, e.g. pods bff
pods() { $K get pods -l "app.kubernetes.io/instance=$RELEASE,app.kubernetes.io/component=$1" -o jsonpath='{range .items[*]}{.metadata.name}{"\n"}{end}'; }
restarts() { $K get pods -l "app.kubernetes.io/instance=$RELEASE" -o jsonpath='{range .items[*]}{range .status.containerStatuses[*]}{.restartCount}{"\n"}{end}{end}' | awk '{s+=$1} END {print s+0}'; }
wait_ready() { $K wait pods -l "app.kubernetes.io/instance=$RELEASE" --for=condition=Ready --timeout="${1:-600s}" >/dev/null; }
node_of() { $K get pod "$1" -o jsonpath='{.spec.nodeName}'; }

# The prober: one pod running curl twice a second until stopped; prints
# "<epoch> <public call status> <signed-in call status>".
probe_start() {
  local avoid=${1:-}
  $K delete pod arcus-probe --ignore-not-found --wait >/dev/null
  local overrides='{"spec":{}}'
  if [ -n "$avoid" ]; then
    overrides=$(printf '{"spec":{"affinity":{"nodeAffinity":{"requiredDuringSchedulingIgnoredDuringExecution":{"nodeSelectorTerms":[{"matchExpressions":[{"key":"kubernetes.io/hostname","operator":"NotIn","values":[%s]}]}]}}}}}' "$avoid")
  fi
  $K run arcus-probe --image="$PROBE_IMAGE" --restart=Never \
    --labels="app.kubernetes.io/instance=$RELEASE,app.kubernetes.io/component=probe" \
    --env="WEB=$WEB" --env="PROBE_USER=${PROBE_USER:-}" --env="PROBE_PASSWORD=${PROBE_PASSWORD:-}" \
    --overrides="$overrides" --command -- sh -c '
      jar=/tmp/jar; signin() { [ -n "$PROBE_USER" ] && curl -s -o /dev/null -c $jar -H "content-type: application/json" \
        -d "{\"login\":\"$PROBE_USER\",\"password\":\"$PROBE_PASSWORD\"}" --max-time 5 "$WEB/api/auth/login"; }
      signin
      while true; do
        a=$(curl -s -o /dev/null -w "%{http_code}" --max-time 2 "$WEB/api/auth/options")
        b=-
        if [ -n "$PROBE_USER" ]; then
          b=$(curl -s -o /dev/null -w "%{http_code}" -b $jar --max-time 4 "$WEB/api/incidents?limit=1")
          [ "$b" = 401 ] && signin
        fi
        echo "$(date +%s) $a $b"; sleep 0.5
      done' >/dev/null
  $K wait pod arcus-probe --for=condition=Ready --timeout=120s >/dev/null
  sleep 5
}

# Stops the prober and appends one result row. Pass when the longest run of
# failed calls is at most MAX_OUTAGE_S seconds and no container restarted
# (unless the test expects restarts).
probe_stop() { # test-name max-outage-seconds restarts-before [allow-restarts]
  local name=$1 max=$2 before=$3 allow=${4:-no}
  local out; out=$($K logs arcus-probe)
  $K delete pod arcus-probe --wait=false >/dev/null
  local summary; summary=$(echo "$out" | awk '
    function bad(c) { return c !~ /^2/ && c != "-" }
    { n++; f = bad($2) || bad($3); if (f) { fails++; if (!start) start=$1; last=$1 } else if (start) { d=last-start+1; if (d>worst) worst=d; start=0 } }
    END { if (start) { d=last-start+1; if (d>worst) worst=d } printf "%d %d %d", n, fails, worst }')
  read -r total fails worst <<< "$summary"
  local after; after=$(restarts)
  local verdict=PASS
  [ "$worst" -le "$max" ] || verdict=FAIL
  if [ "$allow" = no ] && [ "$after" -gt "$before" ]; then verdict=FAIL; fi
  [ -f "$RESULTS" ] || printf '| When (UTC) | Test | Calls | Failed | Longest outage (s) | Allowed (s) | Restarts | Result |\n|---|---|---|---|---|---|---|---|\n' > "$RESULTS"
  printf '| %s | %s | %s | %s | %s | %s | %s | %s |\n' "$(date -u +%Y-%m-%dT%H:%MZ)" "$name" "$total" "$fails" "$worst" "$max" "$((after - before))" "$verdict" >> "$RESULTS"
  log "$name: $verdict (calls $total, failed $fails, longest outage ${worst}s, allowed ${max}s)"
  [ "$verdict" = PASS ]
}

# Node stop/start: kind nodes are containers; elsewhere, a person does it.
node_down() {
  if [ "$CLUSTER" = kind ]; then docker stop "$1" >/dev/null; else
    log "Stop node $1 now (power off the VM / stop the instance), then press Enter"; read -r _; fi
}
node_up() {
  if [ "$CLUSTER" = kind ]; then docker start "$1" >/dev/null; else
    log "Start node $1 again, then press Enter"; read -r _; fi
  kubectl wait node "$1" --for=condition=Ready --timeout=300s >/dev/null
}
