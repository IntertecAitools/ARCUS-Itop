#!/usr/bin/env bash
# HA-06 zone loss: stops every node of one zone (default zone-a: 2 of the 4 kind
# workers) for 5 minutes. Pass: outage at most MAX_OUTAGE_S (default 10 s), measured
# from outside the zone. With one engine pod (kind), pick a zone without it, or
# expect the engine restart time.
. "$(dirname "$0")/lib.sh"
ZONE=${ZONE:-zone-a}
nodes=$(kubectl get nodes -l "topology.kubernetes.io/zone=$ZONE" -o jsonpath='{range .items[*]}{.metadata.name}{"\n"}{end}')
[ -n "$nodes" ] || { log "no nodes in $ZONE"; exit 2; }
avoid=$(echo "$nodes" | sed 's/.*/"&"/' | paste -sd,)
before=$(restarts); probe_start "$avoid"
for n in $nodes; do log "stopping $n ($ZONE)"; node_down "$n"; done
sleep "${DOWN_S:-300}"
for n in $nodes; do node_up "$n"; done; wait_ready
probe_stop "zone loss ($ZONE)" "${MAX_OUTAGE_S:-10}" "$before" yes
