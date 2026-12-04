#!/usr/bin/env bash
# HA-06 storage node loss: stops the node holding the engine's volume (or STORAGE_NODE,
# e.g. a Longhorn/Ceph node holding a replica) for 5 minutes.
# With ReadWriteMany storage that keeps 3 replicas (Azure Files ZRS, EFS, CephFS,
# Longhorn with numberOfReplicas 3) and 2 engine pods: pass at outage <= 10 s.
# On kind (one engine pod on node-local storage) this measures the outage instead
# and is expected to FAIL the 10 s bar: it documents why RWX storage is required.
. "$(dirname "$0")/lib.sh"
target=${STORAGE_NODE:-$(node_of "$(pods engine | head -1)")}
before=$(restarts); probe_start "\"$target\""
log "stopping storage node $target"; node_down "$target"
sleep "${DOWN_S:-300}"
node_up "$target"; wait_ready 900s
probe_stop "storage node loss ($target)" "${MAX_OUTAGE_S:-10}" "$before" yes
