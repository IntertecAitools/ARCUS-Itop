#!/usr/bin/env bash
# HA-06 node loss: stops the node running a bff pod (not the prober's) for 3 minutes.
# Pass: outage at most MAX_OUTAGE_S (default 5 s; on kind the engine has one pod,
# so a node that holds the engine shows the engine's restart time instead; the test
# picks a node without it when it can).
. "$(dirname "$0")/lib.sh"
engine_node=$(node_of "$(pods engine | head -1)")
target=""
for p in $(pods bff); do n=$(node_of "$p"); [ "$n" != "$engine_node" ] && { target=$n; break; }; done
target=${target:-$(node_of "$(pods bff | head -1)")}
before=$(restarts); probe_start "\"$target\""
log "stopping node $target"; node_down "$target"
sleep "${DOWN_S:-180}"
node_up "$target"; wait_ready
probe_stop "node loss ($target)" "${MAX_OUTAGE_S:-5}" "$before" yes
