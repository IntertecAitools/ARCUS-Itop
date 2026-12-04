#!/usr/bin/env bash
# Runs the HA-06 suite in order against the current kubectl context and writes
# results.md. Each test restores what it changed. About 45 minutes on kind.
#   ./kind-up.sh && PROBE_USER=... PROBE_PASSWORD=... ./run-all.sh
here=$(cd "$(dirname "$0")" && pwd)
export RESULTS=${RESULTS:-$here/results.md}
rc=0
for t in pod-kill node-loss zone-loss db-failover storage-node-loss llm-down email-down rolling-upgrade; do
  echo "=== $t"; "$here/$t.sh" || rc=1
done
echo; cat "$RESULTS"
exit $rc
